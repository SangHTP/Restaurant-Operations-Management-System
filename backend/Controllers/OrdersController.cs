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
                    .Where(d => d.Status != "Cancelled")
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
                    .Where(d => d.Status != "Cancelled")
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
                order = new Order
                {
                    EmployeeID = request.EmployeeID,
                    OrderTime = now,
                    Status = "Serving",
                    OrderTables = new List<OrderTable>
                    {
                        new OrderTable { TableID = tableId }
                    },
                    OrderDetails = new List<OrderDetail>()
                };

                _db.Orders.Add(order);
            }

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
                    Status = "Pending",
                    OrderTime = now
                };

                order.OrderDetails.Add(newDetail);
            }

            await _db.SaveChangesAsync();
            await transaction.CommitAsync();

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
                    .Where(d => d.Status != "Cancelled")
                    .Sum(d => d.Quantity * d.UnitPrice)
            };

            if (isNewOrder)
            {
                return CreatedAtAction(
                    nameof(GetOrder),
                    new { id = order.OrderID },
                    result);
            }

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

        order.Status = request.Status;
        await _db.SaveChangesAsync();

        return NoContent();
    }

    // PUT: api/orders/items/5/cancel
    // Chỉ cho phép hủy món khi Status == "Pending" (chưa được bếp làm)
    [HttpPut("items/{orderDetailId:int}/cancel")]
    public async Task<IActionResult> CancelOrderItem(int orderDetailId)
    {
        await using var transaction = await _db.Database.BeginTransactionAsync();

        try
        {
            var detail = await _db.OrderDetails
                .Include(d => d.Order)
                    .ThenInclude(o => o!.OrderDetails)
                .Include(d => d.Order)
                    .ThenInclude(o => o!.OrderTables)
                .FirstOrDefaultAsync(d => d.OrderDetailID == orderDetailId);

            if (detail == null)
            {
                return NotFound(new
                {
                    message = $"Order item #{orderDetailId} was not found."
                });
            }

            if (detail.Order != null &&
                (detail.Order.Status == "Completed" || detail.Order.Status == "Cancelled"))
            {
                return BadRequest(new
                {
                    message = $"Cannot cancel items in a {detail.Order.Status} order."
                });
            }

            if (detail.Status == "Cancelled")
            {
                return BadRequest(new
                {
                    message = "This item has already been cancelled."
                });
            }

            if (detail.Status != "Pending")
            {
                return BadRequest(new
                {
                    message = $"Cannot cancel this item because its status is already '{detail.Status}'."
                });
            }

            detail.Status = "Cancelled";

            // Hoàn lại tồn kho DailyInventories cho ngày gọi món
            DateTime? rawOrderTime = detail.OrderTime;
            var detailDate = (rawOrderTime ?? DateTime.Today).Date;

            var inventory = await _db.DailyInventories
                .FirstOrDefaultAsync(x =>
                    x.MenuItemID == detail.MenuItemID &&
                    x.Date == detailDate);

            if (inventory != null)
            {
                inventory.RemainingQuantity += detail.Quantity;
                if (inventory.RemainingQuantity > inventory.InitialQuantity)
                {
                    inventory.RemainingQuantity = inventory.InitialQuantity;
                }
            }

            // Nếu không còn món nào chưa hủy -> Hủy luôn Order và giải phóng bàn
            bool orderCancelled = false;
            var order = detail.Order;

            if (order != null)
            {
                bool hasActiveItems = order.OrderDetails.Any(d => d.Status != "Cancelled");

                if (!hasActiveItems)
                {
                    order.Status = "Cancelled";
                    orderCancelled = true;

                    var tableIds = order.OrderTables.Select(ot => ot.TableID).ToList();
                    foreach (var tid in tableIds)
                    {
                        bool hasOtherActiveOrder = await _db.Orders.AnyAsync(o =>
                            o.OrderID != order.OrderID &&
                            (o.Status == "Serving" || o.Status == "Pending") &&
                            o.OrderTables.Any(ot => ot.TableID == tid));

                        if (!hasOtherActiveOrder)
                        {
                            await _db.Database.ExecuteSqlInterpolatedAsync(
                                $"UPDATE dbo.Tables SET Status = 'Available' WHERE TableID = {tid}");
                        }
                    }
                }
            }

            await _db.SaveChangesAsync();
            await transaction.CommitAsync();

            return Ok(new
            {
                message = orderCancelled
                    ? "Last item cancelled. Order has been cancelled and the table is now Available."
                    : "Item cancelled successfully.",
                orderDetailID = detail.OrderDetailID,
                orderID = detail.OrderID,
                status = detail.Status,
                orderCancelled
            });
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }
}