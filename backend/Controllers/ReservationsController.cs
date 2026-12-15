using System.Data;
using System.Security.Claims;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestaurantAPI.Data;
using RestaurantAPI.Models;
using RestaurantAPI.Models.DTOs;

namespace backend.Controllers;

[ApiController]
[Authorize(Roles = "Manager,Owner,Admin")]
[Route("api/reservations")]
public sealed class ReservationsController : ControllerBase
{
    private const int ReservationSlotHours = 2;

    private static readonly string[] ActiveReservationStatuses =
    [
        "Pending",
        "Confirmed",
        "Arrived",
        "Chờ xác nhận",
        "Đã xác nhận",
        "Đã đến"
    ];

    private readonly AppDbContext _context;

    public ReservationsController(AppDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<ReservationManagementDto>>> GetAll(
        CancellationToken cancellationToken)
    {
        var reservations = await _context.Reservations
            .AsNoTracking()
            .Include(item => item.Customer)
            .Include(item => item.Table)
                .ThenInclude(table => table!.Area)
            .OrderByDescending(item => item.ReservationTime)
            .ToListAsync(cancellationToken);

        var records = reservations.Select(item => new ReservationManagementDto
        {
            ReservationID = item.ReservationID,
            CustomerName = item.CustomerName,
            CustomerPhone = item.CustomerPhone,
            CustomerEmail = item.Customer?.Email,
            ReservationTime = item.ReservationTime,
            NumberOfGuests = item.NumberOfGuests,
            TableID = item.TableID,
            TableName = item.Table?.TableName,
            AreaName = item.Table?.Area?.AreaName,
            Status = ToUiStatus(item.Status),
            CreatedAt = item.CreatedAt,
            PreorderItems = []
        }).ToList();

        return Ok(records);
    }

    [HttpGet("tables")]
    public async Task<ActionResult<IEnumerable<ReservationTableOptionDto>>> GetTables(
        CancellationToken cancellationToken)
    {
        var tables = await _context.Tables
            .AsNoTracking()
            .Where(item => !item.IsDeleted)
            .OrderBy(item => item.Area!.AreaName)
            .ThenBy(item => item.TableName)
            .Select(item => new ReservationTableOptionDto
            {
                TableID = item.TableID,
                TableName = item.TableName,
                Capacity = item.Capacity,
                AreaName = item.Area!.AreaName
            })
            .ToListAsync(cancellationToken);

        return Ok(tables);
    }

    [HttpPost]
    public async Task<ActionResult<ReservationManagementDto>> Create(
        [FromBody] CreateReservationRequest request,
        CancellationToken cancellationToken)
    {
        var customerName = request.CustomerName.Trim();
        var customerPhone = request.CustomerPhone.Trim();
        if (string.IsNullOrWhiteSpace(customerName) || string.IsNullOrWhiteSpace(customerPhone))
            return BadRequest(new { message = "Customer name and phone number are required." });

        var now = DateTime.Now;
        if (request.ReservationTime <= now)
            return BadRequest(new { message = "Reservation time must be in the future." });

        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var employeeID) ||
            !await _context.Employees.AnyAsync(
                item => item.EmployeeID == employeeID && item.IsActive,
                cancellationToken))
        {
            return Forbid();
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);

        Customer? customer = null;
        if (!string.IsNullOrWhiteSpace(request.CustomerEmail))
        {
            var email = request.CustomerEmail.Trim();
            customer = await _context.Customers
                .FirstOrDefaultAsync(item => item.Email == email, cancellationToken);
        }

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

            // Chỉ chặn Occupied nếu đặt trong vòng 2 tiếng kể từ hiện tại
            if (request.ReservationTime <= now.AddHours(ReservationSlotHours) &&
                string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
            {
                return Conflict(new { message = "The selected table is currently occupied." });
            }

            // Kiểm tra trùng khung giờ ±2 tiếng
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
            EmployeeID = employeeID,
            CustomerID = customer?.CustomerID,
            CustomerName = customerName,
            CustomerPhone = customerPhone,
            ReservationTime = request.ReservationTime,
            NumberOfGuests = request.NumberOfGuests,
            TableID = table?.TableID,
            Status = "Pending",
            CreatedAt = now
        };

        _context.Reservations.Add(reservation);
        if (table != null &&
            request.ReservationTime.Date == now.Date &&
            string.Equals(table.Status, "Available", StringComparison.OrdinalIgnoreCase))
        {
            table.Status = "Reserved";
        }

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return Created("/api/reservations", new ReservationManagementDto
        {
            ReservationID = reservation.ReservationID,
            CustomerName = reservation.CustomerName,
            CustomerPhone = reservation.CustomerPhone,
            CustomerEmail = customer?.Email,
            ReservationTime = reservation.ReservationTime,
            NumberOfGuests = reservation.NumberOfGuests,
            TableID = reservation.TableID,
            TableName = table?.TableName,
            AreaName = table?.Area?.AreaName,
            Status = "Pending",
            CreatedAt = reservation.CreatedAt,
            PreorderItems = []
        });
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(
        int id,
        [FromBody] CreateReservationRequest request,
        CancellationToken cancellationToken)
    {
        await using var transaction = await _context.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);

        var reservation = await _context.Reservations
            .Include(item => item.Table)
            .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);
        if (reservation == null)
            return NotFound(new { message = "Reservation not found." });
        if (reservation.Status is not ("Chờ xác nhận" or "Đã xác nhận" or "Pending" or "Confirmed"))
            return BadRequest(new { message = "Only pending or confirmed reservations can be updated." });

        var customerName = request.CustomerName.Trim();
        var customerPhone = request.CustomerPhone.Trim();
        if (string.IsNullOrWhiteSpace(customerName) || string.IsNullOrWhiteSpace(customerPhone))
            return BadRequest(new { message = "Customer name and phone number are required." });

        var now = DateTime.Now;
        if (request.ReservationTime <= now)
            return BadRequest(new { message = "Reservation time must be in the future." });

        Customer? customer = null;
        if (!string.IsNullOrWhiteSpace(request.CustomerEmail))
        {
            customer = await _context.Customers.FirstOrDefaultAsync(
                item => item.Email == request.CustomerEmail.Trim(),
                cancellationToken);
        }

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

            if (request.ReservationTime <= now.AddHours(ReservationSlotHours) &&
                string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
            {
                return Conflict(new { message = "The selected table is currently occupied." });
            }

            var windowStart = request.ReservationTime.AddHours(-ReservationSlotHours);
            var windowEnd = request.ReservationTime.AddHours(ReservationSlotHours);
            var tableIsBookedAtSameTime = await _context.Reservations.AnyAsync(item =>
                item.ReservationID != id &&
                item.TableID == table.TableID &&
                item.ReservationTime > windowStart &&
                item.ReservationTime < windowEnd &&
                ActiveReservationStatuses.Contains(item.Status!), cancellationToken);

            if (tableIsBookedAtSameTime)
                return Conflict(new { message = "The selected table is already booked around this time." });
        }

        var previousTable = reservation.Table;

        reservation.CustomerID = customer?.CustomerID ?? reservation.CustomerID;
        reservation.CustomerName = customerName;
        reservation.CustomerPhone = customerPhone;
        reservation.ReservationTime = request.ReservationTime;
        reservation.NumberOfGuests = request.NumberOfGuests;
        reservation.TableID = table?.TableID;
        reservation.Table = table;

        if (table != null &&
            request.ReservationTime.Date == now.Date &&
            string.Equals(table.Status, "Available", StringComparison.OrdinalIgnoreCase))
        {
            table.Status = "Reserved";
        }

        await _context.SaveChangesAsync(cancellationToken);

        if (previousTable != null && previousTable.TableID != table?.TableID)
            await ReleaseTableIfUnused(previousTable, now, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    [HttpPatch("{id:int}/status")]
    public async Task<IActionResult> UpdateStatus(
        int id,
        [FromBody] UpdateReservationStatusRequest request,
        CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var employeeID) ||
            !await _context.Employees.AnyAsync(
                item => item.EmployeeID == employeeID && item.IsActive,
                cancellationToken))
        {
            return Forbid();
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(
            IsolationLevel.Serializable,
            cancellationToken);

        var reservation = await _context.Reservations
            .Include(item => item.Table)
            .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);
        if (reservation == null)
            return NotFound(new { message = "Reservation not found." });

        var targetStatus = request.Status.Trim().ToLowerInvariant() switch
        {
            "confirmed" or "đã xác nhận" => "Confirmed",
            "seated" or "arrived" or "đã đến" => "Arrived",
            "cancelled" or "canceled" or "đã hủy" => "Cancelled",
            _ => null
        };
        if (targetStatus == null)
            return BadRequest(new { message = "Status must be Confirmed, Seated, or Cancelled." });

        if (targetStatus == "Confirmed" &&
            reservation.Status is not ("Chờ xác nhận" or "Pending"))
        {
            return BadRequest(new { message = "Only pending reservations can be confirmed." });
        }

        if (targetStatus == "Arrived" &&
            reservation.Status is not ("Đã xác nhận" or "Confirmed"))
        {
            return BadRequest(new { message = "Only confirmed reservations can be marked as seated." });
        }

        // Lưu EmployeeID của quản lý/nhân viên đã xác nhận
        if (targetStatus == "Confirmed")
        {
            reservation.EmployeeID = employeeID;
        }

        reservation.Status = targetStatus;

        var now = DateTime.Now;
        if (reservation.Table != null)
        {
            if (targetStatus == "Arrived")
            {
                reservation.Table.Status = "Occupied";
            }
            else if (targetStatus == "Confirmed" &&
                     reservation.ReservationTime.Date == now.Date &&
                     string.Equals(reservation.Table.Status, "Available", StringComparison.OrdinalIgnoreCase))
            {
                reservation.Table.Status = "Reserved";
            }
            else if (targetStatus == "Cancelled")
            {
                await ReleaseTableIfUnused(reservation.Table, now, cancellationToken);
            }
        }

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    private async Task ReleaseTableIfUnused(Table table, DateTime now, CancellationToken cancellationToken)
    {
        if (!string.Equals(table.Status, "Reserved", StringComparison.OrdinalIgnoreCase))
            return;

        var tomorrow = now.Date.AddDays(1);
        var hasTodayReservation = await _context.Reservations.AnyAsync(item =>
            item.TableID == table.TableID &&
            item.ReservationTime >= now &&
            item.ReservationTime < tomorrow &&
            ActiveReservationStatuses.Contains(item.Status!), cancellationToken);

        var hasActiveOrder = await _context.Orders.AnyAsync(order =>
            order.OrderTables.Any(orderTable => orderTable.TableID == table.TableID) &&
            order.Status != "Completed" &&
            order.Status != "Cancelled" &&
            order.Status != "Đã hoàn thành" &&
            order.Status != "Đã hủy", cancellationToken);

        if (!hasTodayReservation && !hasActiveOrder)
            table.Status = "Available";
    }

    private static string ToUiStatus(string? status) => status switch
    {
        "Chờ xác nhận" or "Pending" => "Pending",
        "Đã xác nhận" or "Confirmed" => "Confirmed",
        "Đã đến" or "Seated" or "Arrived" => "Seated",
        "Đã hủy" or "Cancelled" => "Cancelled",
        _ => status ?? "Pending"
    };
}