using System.Security.Claims;
using System.Data;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestaurantAPI.Data;
using RestaurantAPI.Models;
using RestaurantAPI.Models.DTOs;

namespace backend.Controllers;

[ApiController]
[Authorize(Roles = "Staff,Manager,Owner,Admin")]
[Route("api/reservations")]
public sealed class ReservationsController : ControllerBase
{
    private static readonly string[] ActiveReservationStatuses =
    [
        "Chờ xác nhận",
        "Đã xác nhận",
        "Pending",
        "Confirmed"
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
            .Include(item => item.Preorder)
                .ThenInclude(preorder => preorder!.Items)
                    .ThenInclude(preorderItem => preorderItem.MenuItem)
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
                TableName = item.Table == null ? null : item.Table.TableName,
                AreaName = item.Table == null || item.Table.Area == null ? null : item.Table.Area.AreaName,
                Status = item.Status ?? "Pending",
                CreatedAt = item.CreatedAt,
                PreorderID = item.Preorder?.OrderID,
                PreorderItems = item.Preorder?.Items.Select(preorderItem => new ReservationPreorderItemDto
                {
                    MenuItemID = preorderItem.MenuItemID,
                    ItemName = preorderItem.MenuItem?.ItemName ?? string.Empty,
                    Quantity = preorderItem.Quantity,
                    UnitPrice = preorderItem.UnitPrice,
                    Note = preorderItem.Note
                }).ToList() ?? []
            })
            .ToList();

        foreach (var reservation in records)
            reservation.Status = ToUiStatus(reservation.Status);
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
            if (string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
                return Conflict(new { message = "The selected table is currently occupied." });

            var tableIsBookedAtSameTime = await _context.Reservations.AnyAsync(item =>
                item.TableID == table.TableID &&
                item.ReservationTime == request.ReservationTime &&
                ActiveReservationStatuses.Contains(item.Status!), cancellationToken);
            if (tableIsBookedAtSameTime)
                return Conflict(new { message = "The selected table already has a reservation at this time." });
        }

        if (request.PreorderItems.Count > 0 && table == null)
            return BadRequest(new { message = "Assign a table before placing a pre-order." });
        var preorderMenuItems = await GetActivePreorderMenuItems(request.PreorderItems, cancellationToken);
        if (preorderMenuItems.Error != null)
            return BadRequest(new { message = preorderMenuItems.Error });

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
        await _context.SaveChangesAsync(cancellationToken);

        if (request.PreorderItems.Count > 0)
        {
            _context.ReservationPreorders.Add(new ReservationPreorder
            {
                ReservationID = reservation.ReservationID,
                CreatedAt = now,
                Items = CreatePreorderItems(reservation.ReservationID, request.PreorderItems, preorderMenuItems.MenuItems)
            });
        }
        if (table != null)
            table.Status = "Reserved";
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
            PreorderItems = request.PreorderItems.Select(item => new ReservationPreorderItemDto
            {
                MenuItemID = item.MenuItemID,
                ItemName = preorderMenuItems.MenuItems[item.MenuItemID].ItemName,
                Quantity = item.Quantity,
                UnitPrice = preorderMenuItems.MenuItems[item.MenuItemID].Price,
                Note = item.Note
            }).ToList()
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
        if (request.ReservationTime <= DateTime.Now)
            return BadRequest(new { message = "Reservation time must be in the future." });
        if (request.PreorderItems.Count > 0 && !request.TableID.HasValue)
            return BadRequest(new { message = "Assign a table before placing a pre-order." });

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
            if (string.Equals(table.Status, "Occupied", StringComparison.OrdinalIgnoreCase))
                return Conflict(new { message = "The selected table is currently occupied." });

            var tableIsBookedAtSameTime = await _context.Reservations.AnyAsync(item =>
                item.ReservationID != id &&
                item.TableID == table.TableID &&
                item.ReservationTime == request.ReservationTime &&
                ActiveReservationStatuses.Contains(item.Status!), cancellationToken);
            if (tableIsBookedAtSameTime)
                return Conflict(new { message = "The selected table already has a reservation at this time." });
        }

        var previousTable = reservation.Table;
        var existingPreorder = await _context.ReservationPreorders
            .Include(item => item.Items)
            .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);
        if (existingPreorder?.OrderID != null)
            return BadRequest(new { message = "A reservation cannot be edited after its pre-order has been sent to the kitchen." });

        var preorderMenuItems = await GetActivePreorderMenuItems(request.PreorderItems, cancellationToken);
        if (preorderMenuItems.Error != null)
            return BadRequest(new { message = preorderMenuItems.Error });

        reservation.CustomerID = customer?.CustomerID;
        reservation.CustomerName = customerName;
        reservation.CustomerPhone = customerPhone;
        reservation.ReservationTime = request.ReservationTime;
        reservation.NumberOfGuests = request.NumberOfGuests;
        reservation.TableID = table?.TableID;
        reservation.Table = table;

        if (existingPreorder != null && existingPreorder.OrderID == null)
        {
            _context.ReservationPreorderItems.RemoveRange(existingPreorder.Items);
            if (request.PreorderItems.Count == 0)
                _context.ReservationPreorders.Remove(existingPreorder);
            else
                existingPreorder.Items = CreatePreorderItems(id, request.PreorderItems, preorderMenuItems.MenuItems);
        }
        else if (request.PreorderItems.Count > 0)
        {
            _context.ReservationPreorders.Add(new ReservationPreorder
            {
                ReservationID = id,
                CreatedAt = DateTime.Now,
                Items = CreatePreorderItems(id, request.PreorderItems, preorderMenuItems.MenuItems)
            });
        }
        if (table != null)
            table.Status = "Reserved";
        await _context.SaveChangesAsync(cancellationToken);

        if (previousTable != null && previousTable.TableID != table?.TableID)
            await ReleaseTableIfUnused(previousTable, DateTime.Now, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    [HttpPatch("{id:int}/status")]
    public async Task<IActionResult> UpdateStatus(
        int id,
        [FromBody] UpdateReservationStatusRequest request,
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

        var targetStatus = request.Status.Trim().ToLowerInvariant() switch
        {
            "confirmed" or "đã xác nhận" => "Confirmed",
            "seated" or "arrived" or "đã đến" => "Arrived",
            _ => null
        };
        if (targetStatus == null)
            return BadRequest(new { message = "Status must be Confirmed or Seated." });

        if (targetStatus == "Confirmed" &&
            reservation.Status is not ("Chờ xác nhận" or "Pending"))
        {
            return BadRequest(new { message = "Only pending reservations can be confirmed." });
        }

        if (targetStatus == "Confirmed")
        {
            var preorder = await _context.ReservationPreorders
                .Include(item => item.Items)
                .FirstOrDefaultAsync(item => item.ReservationID == id, cancellationToken);
            if (preorder is { Items.Count: > 0, OrderID: null })
            {
                if (reservation.TableID == null)
                    return BadRequest(new { message = "Assign a table before confirming this pre-order." });
                if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var employeeID) ||
                    !await _context.Employees.AnyAsync(
                        item => item.EmployeeID == employeeID && item.IsActive,
                        cancellationToken))
                {
                    return Forbid();
                }

                var now = DateTime.Now;
                var order = new Order
                {
                    EmployeeID = employeeID,
                    OrderTime = now,
                    Status = "Serving",
                    OrderTables = [new OrderTable { TableID = reservation.TableID.Value }]
                };
                _context.Orders.Add(order);
                await _context.SaveChangesAsync(cancellationToken);

                foreach (var preorderItem in preorder.Items)
                {
                    _context.OrderDetails.Add(new OrderDetail
                    {
                        OrderID = order.OrderID,
                        MenuItemID = preorderItem.MenuItemID,
                        Quantity = preorderItem.Quantity,
                        UnitPrice = preorderItem.UnitPrice,
                        Note = preorderItem.Note,
                        Status = "Chờ chế biến",
                        OrderTime = now
                    });
                }
                preorder.OrderID = order.OrderID;
            }
        }

        if (targetStatus == "Arrived" &&
            reservation.Status is not ("Đã xác nhận" or "Confirmed"))
        {
            return BadRequest(new { message = "Only confirmed reservations can be marked as seated." });
        }

        reservation.Status = targetStatus;
        if (reservation.Table != null)
            reservation.Table.Status = targetStatus == "Arrived" ? "Occupied" : "Reserved";

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    private async Task<(Dictionary<int, MenuItem> MenuItems, string? Error)> GetActivePreorderMenuItems(
        List<ReservationPreorderItemRequest> requestedItems,
        CancellationToken cancellationToken)
    {
        if (requestedItems.Any(item => item.MenuItemID <= 0 || item.Quantity is < 1 or > 1000))
            return ([], "Pre-order items must have a valid menu item and quantity between 1 and 1000.");

        var itemIds = requestedItems.Select(item => item.MenuItemID).Distinct().ToList();
        if (itemIds.Count != requestedItems.Count)
            return ([], "Each pre-order menu item can only appear once.");

        var menuItems = await _context.MenuItems
            .Where(item => itemIds.Contains(item.MenuItemID) && item.IsActive)
            .ToDictionaryAsync(item => item.MenuItemID, cancellationToken);
        if (menuItems.Count != itemIds.Count)
            return ([], "One or more pre-order menu items do not exist or are inactive.");

        return (menuItems, null);
    }

    private static List<ReservationPreorderItem> CreatePreorderItems(
        int reservationID,
        List<ReservationPreorderItemRequest> requestedItems,
        IReadOnlyDictionary<int, MenuItem> menuItems) =>
        requestedItems.Select(item => new ReservationPreorderItem
        {
            ReservationID = reservationID,
            MenuItemID = item.MenuItemID,
            Quantity = item.Quantity,
            UnitPrice = menuItems[item.MenuItemID].Price,
            Note = string.IsNullOrWhiteSpace(item.Note) ? null : item.Note.Trim()
        }).ToList();

    private async Task ReleaseTableIfUnused(Table table, DateTime now, CancellationToken cancellationToken)
    {
        if (!string.Equals(table.Status, "Reserved", StringComparison.OrdinalIgnoreCase))
            return;

        var hasUpcomingReservation = await _context.Reservations.AnyAsync(item =>
            item.TableID == table.TableID &&
            item.ReservationTime >= now &&
            ActiveReservationStatuses.Contains(item.Status!), cancellationToken);
        var hasActiveOrder = await _context.Orders.AnyAsync(order =>
            order.OrderTables.Any(orderTable => orderTable.TableID == table.TableID) &&
            order.Status != "Completed" &&
            order.Status != "Cancelled" &&
            order.Status != "Đã hoàn thành" &&
            order.Status != "Đã hủy", cancellationToken);

        if (!hasUpcomingReservation && !hasActiveOrder)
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
