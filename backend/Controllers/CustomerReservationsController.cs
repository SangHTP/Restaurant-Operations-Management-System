using System.Security.Claims;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestaurantAPI.Data;
using RestaurantAPI.Models;
using RestaurantAPI.Models.DTOs;

namespace RestaurantAPI.Controllers;

[ApiController]
[Route("api/customer-reservations")]
public class CustomerReservationsController : ControllerBase
{
    private static readonly string[] ActiveReservationStatuses =
    [
        "Pending",
        "Confirmed",
        "Arrived",
        "Chờ xác nhận",
        "Đã xác nhận",
        "Đã đến"
    ];

    private static readonly string[] StaffCancellableStatuses =
    [
        "Pending",
        "Confirmed",
        "Chờ xác nhận",
        "Đã xác nhận"
    ];

    private const int CustomerCancellationNoticeHours = 2;
    private const int ReservationSlotHours = 2;
    private const string CustomerCancellationDeadlineMessage =
        "You can only cancel a reservation at least 2 hours before the reservation time.";

    private readonly AppDbContext _context;

    public CustomerReservationsController(AppDbContext context)
    {
        _context = context;
    }

    // API MỚI: Lấy danh sách ID các bàn đã có người đặt trùng khung giờ (±2 tiếng) để làm mờ trên sơ đồ
    [AllowAnonymous]
    [HttpGet("booked-tables")]
    public async Task<ActionResult<IEnumerable<int>>> GetBookedTables(
        [FromQuery] DateTime reservationTime,
        CancellationToken cancellationToken)
    {
        if (reservationTime == default)
            return Ok(Array.Empty<int>());

        var windowStart = reservationTime.AddHours(-ReservationSlotHours);
        var windowEnd = reservationTime.AddHours(ReservationSlotHours);

        var bookedTableIds = await _context.Reservations
            .AsNoTracking()
            .Where(item =>
                item.TableID.HasValue &&
                ActiveReservationStatuses.Contains(item.Status!) &&
                item.ReservationTime > windowStart &&
                item.ReservationTime < windowEnd)
            .Select(item => item.TableID!.Value)
            .Distinct()
            .ToListAsync(cancellationToken);

        return Ok(bookedTableIds);
    }

    [Authorize(Roles = "Customer")]
    [HttpGet]
    public async Task<ActionResult<IEnumerable<CustomerReservationFeedbackDto>>> GetForCustomer(
        CancellationToken cancellationToken)
    {
        if (!TryGetCustomerId(out var customerId))
            return Forbid();

        var customer = await _context.Customers
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.CustomerID == customerId, cancellationToken);

        if (customer == null)
            return NotFound(new { message = "This account is not linked to a customer record." });

        var reservations = await _context.Reservations
            .AsNoTracking()
            .Include(reservation => reservation.Table)
                .ThenInclude(table => table!.Area)
            .Include(reservation => reservation.Feedbacks)
            .Where(reservation => reservation.CustomerID == customer.CustomerID)
            .OrderByDescending(reservation => reservation.ReservationTime)
            .ToListAsync(cancellationToken);

        var now = DateTime.Now;
        return Ok(reservations.Select(reservation =>
        {
            var feedback = reservation.Feedbacks.FirstOrDefault();
            return new CustomerReservationFeedbackDto
            {
                ReservationID = reservation.ReservationID,
                ReservationTime = reservation.ReservationTime,
                NumberOfGuests = reservation.NumberOfGuests,
                Status = reservation.Status,
                TableName = reservation.Table?.TableName,
                AreaName = reservation.Table?.Area?.AreaName,
                TableID = reservation.TableID,
                PreorderID = null,
                PreorderItems = [],
                CanReview = ReservationFeedbackController.IsReviewEligible(reservation.Status, reservation.ReservationTime),
                CanCancel = CanCustomerCancel(reservation.Status, reservation.ReservationTime, now),
                Feedback = feedback == null ? null : new ReservationFeedbackListDto
                {
                    ReservationFeedbackID = feedback.ReservationFeedbackID,
                    ReservationID = feedback.ReservationID,
                    CustomerID = feedback.CustomerID,
                    CustomerName = customer.FullName,
                    Rating = feedback.Rating,
                    Content = feedback.Content,
                    CreatedAt = feedback.CreatedAt,
                    TableName = reservation.Table?.TableName,
                    AreaName = reservation.Table?.Area?.AreaName
                }
            };
        }));
    }

    [Authorize(Roles = "Customer")]
    [HttpPost]
    public async Task<ActionResult<CustomerReservationFeedbackDto>> CreateForCustomer(
        [FromBody] CreateCustomerReservationRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCustomerId(out var customerId))
            return Forbid();

        var customer = await _context.Customers
            .FirstOrDefaultAsync(item => item.CustomerID == customerId, cancellationToken);
        if (customer == null)
            return NotFound(new { message = "Customer account was not found." });

        var now = DateTime.Now;
        if (request.ReservationTime <= now)
            return BadRequest(new { message = "Reservation time must be in the future." });
        if (request.NumberOfGuests is < 1 or > 30)
            return BadRequest(new { message = "Number of guests must be between 1 and 30." });

        await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);

        Table? table = null;
        if (request.TableID.HasValue)
        {
            table = await _context.Tables
                .Include(item => item.Area)
                .FirstOrDefaultAsync(
                    item => item.TableID == request.TableID.Value && !item.IsDeleted,
                    cancellationToken);
            if (table == null)
                return BadRequest(new { message = "The selected table does not exist or is unavailable." });
            if (table.Capacity < request.NumberOfGuests)
                return BadRequest(new { message = "The selected table does not have enough seats for this reservation." });

            // Chỉ chặn nếu đặt gần giờ hiện tại (±2 tiếng) mà bàn đang có khách ngồi
            if (request.ReservationTime <= now.AddHours(ReservationSlotHours) &&
                string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
            {
                return Conflict(new { message = "The selected table is currently occupied." });
            }

            var windowStart = request.ReservationTime.AddHours(-ReservationSlotHours);
            var windowEnd = request.ReservationTime.AddHours(ReservationSlotHours);
            var tableIsBookedAtSameTime = await _context.Reservations.AnyAsync(item =>
                item.TableID == table.TableID &&
                item.ReservationTime > windowStart &&
                item.ReservationTime < windowEnd &&
                ActiveReservationStatuses.Contains(item.Status!), cancellationToken);

            if (tableIsBookedAtSameTime)
                return Conflict(new { message = "The selected table is already booked around this time." });
        }

        var reservation = new Reservation
        {
            EmployeeID = null,
            CustomerID = customer.CustomerID,
            CustomerName = customer.FullName,
            CustomerPhone = customer.Phone,
            ReservationTime = request.ReservationTime,
            NumberOfGuests = request.NumberOfGuests,
            TableID = table?.TableID,
            Status = "Pending",
            CreatedAt = now
        };
        _context.Reservations.Add(reservation);

        // Nếu đặt cho hôm nay và bàn đang Available thì đánh dấu Reserved
        if (table != null &&
            request.ReservationTime.Date == now.Date &&
            string.Equals(table.Status, "Available", StringComparison.OrdinalIgnoreCase))
        {
            table.Status = "Reserved";
        }

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return Created("/api/customer-reservations", new CustomerReservationFeedbackDto
        {
            ReservationID = reservation.ReservationID,
            ReservationTime = reservation.ReservationTime,
            NumberOfGuests = reservation.NumberOfGuests,
            TableID = reservation.TableID,
            TableName = table?.TableName,
            AreaName = table?.Area?.AreaName,
            Status = reservation.Status,
            PreorderItems = [],
            CanCancel = CanCustomerCancel(reservation.Status, reservation.ReservationTime, DateTime.Now),
            CanReview = false
        });
    }

    [Authorize(Roles = "Customer")]
    [HttpPatch("{id:int}/cancel")]
    public async Task<IActionResult> CancelForCustomer(
        int id,
        CancellationToken cancellationToken)
    {
        if (!TryGetCustomerId(out var customerId))
            return Forbid();

        return await CancelReservation(id, customerId, isStaffOverride: false, cancellationToken);
    }

    [Authorize(Roles = "Staff,Manager,Owner,Admin")]
    [HttpPatch("{id:int}/staff-cancel")]
    public Task<IActionResult> CancelForStaff(int id, CancellationToken cancellationToken) =>
        CancelReservation(id, customerID: null, isStaffOverride: true, cancellationToken);

    private async Task<IActionResult> CancelReservation(
        int id,
        int? customerID,
        bool isStaffOverride,
        CancellationToken cancellationToken)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        var reservation = await _context.Reservations
            .Include(item => item.Table)
            .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);

        if (reservation == null)
            return NotFound(new { message = "Reservation not found." });

        if (customerID.HasValue && reservation.CustomerID != customerID.Value)
            return Forbid();

        // QUY TẮC MỚI: Khách hàng chỉ được hủy khi đơn vẫn là Pending (chưa xác nhận)
        if (!isStaffOverride)
        {
            if (reservation.Status is not ("Pending" or "Chờ xác nhận"))
                return BadRequest(new { message = "Confirmed reservations cannot be cancelled online. Please contact the restaurant." });
        }
        else if (!IsStaffCancellableStatus(reservation.Status))
        {
            return BadRequest(new { message = "Only pending or confirmed reservations can be cancelled." });
        }

        var now = DateTime.Now;
        if (!isStaffOverride &&
            reservation.ReservationTime < now.AddHours(CustomerCancellationNoticeHours))
        {
            return BadRequest(new { message = CustomerCancellationDeadlineMessage });
        }

        reservation.Status = "Cancelled";
        if (reservation.Table is { Status: var tableStatus } table &&
            string.Equals(tableStatus, "Reserved", StringComparison.OrdinalIgnoreCase))
        {
            var hasOtherUpcomingReservation = await _context.Reservations.AnyAsync(item =>
                item.ReservationID != reservation.ReservationID &&
                item.TableID == reservation.TableID &&
                item.ReservationTime >= now &&
                StaffCancellableStatuses.Contains(item.Status!), cancellationToken);
            var hasActiveOrder = await _context.Orders.AnyAsync(order =>
                order.OrderTables.Any(orderTable => orderTable.TableID == table.TableID) &&
                order.Status != "Completed" &&
                order.Status != "Cancelled" &&
                order.Status != "Đã hoàn thành" &&
                order.Status != "Đã hủy", cancellationToken);

            if (!hasOtherUpcomingReservation && !hasActiveOrder)
                table.Status = "Available";
        }

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    private static bool IsStaffCancellableStatus(string? status) =>
        status is not null && StaffCancellableStatuses.Contains(status, StringComparer.OrdinalIgnoreCase);

    private static bool CanCustomerCancel(string? status, DateTime reservationTime, DateTime now) =>
        status is ("Pending" or "Chờ xác nhận") &&
        reservationTime >= now.AddHours(CustomerCancellationNoticeHours);

    private bool TryGetCustomerId(out int customerId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out customerId);
}