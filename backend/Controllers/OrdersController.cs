using System.Data;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Data.SqlClient;
using backend.database;
using backend.Models.DTOs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestaurantAPI.Models;

namespace backend.Controllers;

[ApiController]
[Route("api/orders")]
public class OrdersController : ControllerBase
{
    private static readonly string[] OrderStatuses =
    {
        "Pending",
        "Serving",
        "Completed",
        "Cancelled"
    };

    private readonly AppDbContext _db;

    public OrdersController(AppDbContext db)
    {
        _db = db;
    }

    // GET: api/orders
    [HttpGet]
    public async Task<ActionResult<IEnumerable<OrderListDto>>> GetOrders(
        [FromQuery] string? status,
        [FromQuery] DateTime? date)
    {
        var query = _db.Orders
            .AsNoTracking()
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(status))
        {
            query = query.Where(o => o.Status == status);
        }

        if (date.HasValue)
        {
            var day = date.Value.Date;

            query = query.Where(o =>
                o.OrderTime >= day &&
                o.OrderTime < day.AddDays(1));
        }

        var orders = await query
            .OrderByDescending(o => o.OrderTime)
            .Select(o => new OrderListDto
            {
                OrderID = o.OrderID,
                EmployeeID = o.EmployeeID,
                OrderTime = o.OrderTime,
                Status = o.Status,

                TableIDs = o.OrderTables
                    .Select(t => t.TableID)
                    .ToList(),

                Items = o.OrderDetails
                    .Select(d => new OrderDetailDto
                    {
                        OrderDetailID = d.OrderDetailID,
                        MenuItemID = d.MenuItemID,
                        ItemName = d.MenuItem == null
                            ? ""
                            : d.MenuItem.ItemName,
                        Quantity = d.Quantity,
                        UnitPrice = d.UnitPrice,
                        Note = d.Note,
                        Status = d.Status
                    })
                    .ToList(),

                Total = o.OrderDetails
                    .Sum(d => d.Quantity * d.UnitPrice)
            })
            .ToListAsync();

        return Ok(orders);
    }

    // GET: api/orders/1
    [HttpGet("{id:int}")]
    public async Task<ActionResult<OrderListDto>> GetOrder(int id)
    {
        var order = await _db.Orders
            .AsNoTracking()
            .Where(o => o.OrderID == id)
            .Select(o => new OrderListDto
            {
                OrderID = o.OrderID,
                EmployeeID = o.EmployeeID,
                OrderTime = o.OrderTime,
                Status = o.Status,

                TableIDs = o.OrderTables
                    .Select(t => t.TableID)
                    .ToList(),

                Items = o.OrderDetails
                    .Select(d => new OrderDetailDto
                    {
                        OrderDetailID = d.OrderDetailID,
                        MenuItemID = d.MenuItemID,
                        ItemName = d.MenuItem == null
                            ? ""
                            : d.MenuItem.ItemName,
                        Quantity = d.Quantity,
                        UnitPrice = d.UnitPrice,
                        Note = d.Note,
                        Status = d.Status
                    })
                    .ToList(),

                Total = o.OrderDetails
                    .Sum(d => d.Quantity * d.UnitPrice)
            })
            .FirstOrDefaultAsync();

        if (order == null)
        {
            return NotFound(new
            {
                message = $"Order #{id} was not found."
            });
        }

        return Ok(order);
    }

    // POST: api/orders
    // One request = one table.
    // If the table already has a Serving order, append new details.
    // Otherwise, create a new order.
    [HttpPost]
    public async Task<ActionResult<OrderListDto>> CreateOrder(
        CreateOrderRequest request)
    {
        if (request.Items == null || request.Items.Count == 0)
        {
            return BadRequest(new
            {
                message = "An order must contain at least one item."
            });
        }

        // This implementation supports exactly one table per request.
        if (request.TableIDs == null || request.TableIDs.Count != 1)
        {
            return BadRequest(new
            {
                message = "Please select exactly one table for each order."
            });
        }

        var tableId = request.TableIDs[0];

        if (tableId < 1)
        {
            return BadRequest(new
            {
                message = "TableID must be a positive integer."
            });
        }

        // Check employee.
        var employeeExists = await _db.Database
            .SqlQuery<int>(
                $"SELECT COUNT(*) AS [Value] FROM Employees WHERE EmployeeID = {request.EmployeeID}")
            .SingleAsync() > 0;

        if (!employeeExists)
        {
            return BadRequest(new
            {
                message = "The specified EmployeeID does not exist."
            });
        }

        // Check table.
        var tableExists = await _db.Database
            .SqlQuery<int>(
                $"SELECT COUNT(*) AS [Value] FROM Tables WHERE TableID = {tableId}")
            .SingleAsync() > 0;

        if (!tableExists)
        {
            return BadRequest(new
            {
                message = $"TableID {tableId} does not exist."
            });
        }

        // Validate menu items.
        var itemIds = request.Items
            .Select(i => i.MenuItemID)
            .Distinct()
            .ToList();

        var menuItems = await _db.MenuItems
            .Where(m => itemIds.Contains(m.MenuItemID) && m.IsActive)
            .ToDictionaryAsync(m => m.MenuItemID);

        if (menuItems.Count != itemIds.Count)
        {
            return BadRequest(new
            {
                message = "One or more menu items do not exist or are inactive."
            });
        }

        await using var transaction =
            await _db.Database.BeginTransactionAsync();

        try
        {
            // Acquire a SQL Server application lock for this table.
            // Different tables can still create orders independently.
            var lockResource = $"Order_Table_{tableId}";

            var connection = _db.Database.GetDbConnection();

            await using var command = connection.CreateCommand();

            command.Transaction = transaction.GetDbTransaction();
            command.CommandText = """
                DECLARE @result int;

                EXEC @result = sys.sp_getapplock
                    @Resource = @Resource,
                    @LockMode = 'Exclusive',
                    @LockOwner = 'Transaction',
                    @LockTimeout = 10000;

                SELECT @result;
                """;

            var parameter = command.CreateParameter();
            parameter.ParameterName = "@Resource";
            parameter.Value = lockResource;
            command.Parameters.Add(parameter);

            var lockResultValue = await command.ExecuteScalarAsync();

            var lockResult = Convert.ToInt32(lockResultValue);

            if (lockResult < 0)
            {
                throw new InvalidOperationException(
                    $"Could not acquire table lock. sp_getapplock returned {lockResult}.");
            }

            // Find the active order belonging to this table.
            var order = await _db.Orders
                .Where(o =>
                    o.Status == "Serving" &&
                    o.OrderTables.Any(t => t.TableID == tableId))
                .Include(o => o.OrderTables)
                .Include(o => o.OrderDetails)
                    .ThenInclude(d => d.MenuItem)
                .OrderByDescending(o => o.OrderTime)
                .ThenByDescending(o => o.OrderID)
                .FirstOrDefaultAsync();

            var isNewOrder = order == null;
            var now = DateTime.Now;

            if (order == null)
            {
                // No active order: create a new one.
                order = new Order
                {
                    EmployeeID = request.EmployeeID,
                    OrderTime = now,
                    Status = "Serving",

                    OrderTables = new List<OrderTable>
                    {
                        new OrderTable
                        {
                            TableID = tableId
                        }
                    },

                    OrderDetails = new List<OrderDetail>()
                };

                _db.Orders.Add(order);
            }

            // Append only new details.
            // Never delete or recreate existing details because
            // TRG_Deduct_Inventory may deduct inventory again.
            foreach (var item in request.Items)
            {
                var newDetail = new OrderDetail
                {
                    MenuItemID = item.MenuItemID,
                    Quantity = item.Quantity,
                    UnitPrice = menuItems[item.MenuItemID].Price,

                    Note = string.IsNullOrWhiteSpace(item.Note)
                        ? null
                        : item.Note.Trim(),

                    Status = "Chờ chế biến",
                    OrderTime = now
                };

                order.OrderDetails.Add(newDetail);
            }

            await _db.SaveChangesAsync();

            await transaction.CommitAsync();

            // Build the updated order response.
            var result = new OrderListDto
            {
                OrderID = order.OrderID,
                EmployeeID = order.EmployeeID,
                OrderTime = order.OrderTime,
                Status = order.Status,

                TableIDs = order.OrderTables
                    .Select(t => t.TableID)
                    .ToList(),

                Items = order.OrderDetails
                    .Select(d => new OrderDetailDto
                    {
                        OrderDetailID = d.OrderDetailID,
                        MenuItemID = d.MenuItemID,

                        ItemName = d.MenuItem == null
                            ? menuItems.GetValueOrDefault(d.MenuItemID)?.ItemName ?? ""
                            : d.MenuItem.ItemName,

                        Quantity = d.Quantity,
                        UnitPrice = d.UnitPrice,
                        Note = d.Note,
                        Status = d.Status
                    })
                    .ToList(),

                Total = order.OrderDetails
                    .Sum(d => d.Quantity * d.UnitPrice)
            };

            if (isNewOrder)
            {
                return CreatedAtAction(
                    nameof(GetOrder),
                    new { id = order.OrderID },
                    result);
            }

            // Existing order was updated, not newly created.
            return Ok(result);
        }
        catch (DbUpdateException ex)
        {
            await transaction.RollbackAsync();

            return Conflict(new
            {
                message = "Unable to save the order. Please check today's inventory and item quantities.",
                detail = ex.GetBaseException().Message
            });
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    // PUT: api/orders/1
    [HttpPut("{id:int}")]
    public async Task<IActionResult> UpdateOrderStatus(
        int id,
        UpdateOrderStatusRequest request)
    {
        if (!OrderStatuses.Contains(request.Status))
        {
            return BadRequest(new
            {
                message = "Invalid order status.",
                allowed = OrderStatuses
            });
        }

        var order = await _db.Orders.FindAsync(id);

        if (order == null)
        {
            return NotFound(new
            {
                message = $"Order #{id} was not found."
            });
        }

        // Update status only. Do not recreate order details.
        order.Status = request.Status;

        await _db.SaveChangesAsync();

        return NoContent();
    }
}
