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
    private static readonly string[] CancellableStatuses =
    [
        "Chờ xác nhận",
        "Đã xác nhận",
        "Pending",
        "Confirmed"
    ];
    private const int CustomerCancellationNoticeHours = 2;
    private const string CustomerCancellationDeadlineMessage =
        "You can only cancel a reservation at least 2 hours before the reservation time.";

    private readonly AppDbContext _context;

    public CustomerReservationsController(AppDbContext context)
    {
        _context = context;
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
            .Include(reservation => reservation.Preorder)
                .ThenInclude(preorder => preorder!.Items)
                    .ThenInclude(item => item.MenuItem)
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
                PreorderID = reservation.Preorder?.OrderID,
                PreorderItems = reservation.Preorder?.Items.Select(item => new ReservationPreorderItemDto
                {
                    MenuItemID = item.MenuItemID,
                    ItemName = item.MenuItem?.ItemName ?? string.Empty,
                    Quantity = item.Quantity,
                    UnitPrice = item.UnitPrice,
                    Note = item.Note
                }).ToList() ?? [],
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

        if (request.ReservationTime <= DateTime.Now)
            return BadRequest(new { message = "Reservation time must be in the future." });
        if (request.NumberOfGuests is < 1 or > 30)
            return BadRequest(new { message = "Number of guests must be between 1 and 30." });

        if (request.PreorderItems.Count > 0 && !request.TableID.HasValue)
            return BadRequest(new { message = "Select a table before placing a pre-order." });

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
            if (string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
                return Conflict(new { message = "The selected table is currently occupied." });

            var tableIsBookedAtSameTime = await _context.Reservations.AnyAsync(item =>
                item.TableID == table.TableID &&
                item.ReservationTime == request.ReservationTime &&
                CancellableStatuses.Contains(item.Status!), cancellationToken);
            if (tableIsBookedAtSameTime)
                return Conflict(new { message = "The selected table already has a reservation at this time." });
        }

        var preorderMenuItems = new Dictionary<int, MenuItem>();
        if (request.PreorderItems.Count > 0)
        {
            if (request.PreorderItems.Any(item => item.MenuItemID <= 0 || item.Quantity is < 1 or > 1000))
                return BadRequest(new { message = "Pre-order items must have a valid menu item and quantity between 1 and 1000." });

            var itemIds = request.PreorderItems.Select(item => item.MenuItemID).Distinct().ToList();
            if (itemIds.Count != request.PreorderItems.Count)
                return BadRequest(new { message = "Each pre-order menu item can only appear once." });
            preorderMenuItems = await _context.MenuItems
                .Where(item => itemIds.Contains(item.MenuItemID) && item.IsActive)
                .ToDictionaryAsync(item => item.MenuItemID, cancellationToken);
            if (preorderMenuItems.Count != itemIds.Count)
                return BadRequest(new { message = "One or more pre-order menu items do not exist or are inactive." });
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
            CreatedAt = DateTime.Now
        };
        _context.Reservations.Add(reservation);
        await _context.SaveChangesAsync(cancellationToken);

        if (request.PreorderItems.Count > 0)
        {
            _context.ReservationPreorders.Add(new ReservationPreorder
            {
                ReservationID = reservation.ReservationID,
                CreatedAt = DateTime.Now,
                Items = request.PreorderItems.Select(item => new ReservationPreorderItem
                {
                    ReservationID = reservation.ReservationID,
                    MenuItemID = item.MenuItemID,
                    Quantity = item.Quantity,
                    UnitPrice = preorderMenuItems[item.MenuItemID].Price,
                    Note = string.IsNullOrWhiteSpace(item.Note) ? null : item.Note.Trim()
                }).ToList()
            });
        }
        if (table != null)
            table.Status = "Reserved";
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
            PreorderItems = request.PreorderItems.Select(item => new ReservationPreorderItemDto
            {
                MenuItemID = item.MenuItemID,
                ItemName = preorderMenuItems[item.MenuItemID].ItemName,
                Quantity = item.Quantity,
                UnitPrice = preorderMenuItems[item.MenuItemID].Price,
                Note = item.Note
            }).ToList(),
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
            .Include(item => item.Preorder)
                .ThenInclude(preorder => preorder!.Order)
            .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);

        if (reservation == null)
            return NotFound(new { message = "Reservation not found." });

        if (customerID.HasValue && reservation.CustomerID != customerID.Value)
            return Forbid();

        if (!IsCancellableStatus(reservation.Status))
            return BadRequest(new { message = "Only pending or confirmed reservations can be cancelled." });

        if (reservation.Preorder?.OrderID != null &&
            reservation.Preorder.Order?.Status is not ("Cancelled" or "Đã hủy"))
        {
            return Conflict(new { message = "This pre-order has been sent to the kitchen. Cancel the order before cancelling the reservation." });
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
                CancellableStatuses.Contains(item.Status!), cancellationToken);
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

    private static bool IsCancellableStatus(string? status) =>
        status is not null && CancellableStatuses.Contains(status, StringComparer.OrdinalIgnoreCase);

    private static bool CanCustomerCancel(string? status, DateTime reservationTime, DateTime now) =>
        IsCancellableStatus(status) &&
        reservationTime >= now.AddHours(CustomerCancellationNoticeHours);

    private bool TryGetCustomerId(out int customerId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out customerId);
}
