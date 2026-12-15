using backend.database;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [ApiController]
    [Authorize]
    [Route("api/daily-inventories")]
    public class DailyInventoriesController : ControllerBase
    {
        private readonly AppDbContext _context;

        public DailyInventoriesController(AppDbContext context)
        {
            _context = context;
        }

        // GET: /api/daily-inventories?date=2026-10-29
        // Cho phép cả Kitchen xem số lượng món trong ngày
        [HttpGet]
        [Authorize(Roles = "Owner,Admin,Manager,Kitchen,Staff")]
        public async Task<IActionResult> GetDailyInventories(
            [FromQuery] DateTime? date)
        {
            var selectedDate = (date ?? DateTime.Today).Date;

            var inventories = await _context.DailyInventories
                .AsNoTracking()
                .Where(x => x.Date == selectedDate)
                .Join(
                    _context.MenuItems.AsNoTracking(),
                    inventory => inventory.MenuItemID,
                    menuItem => menuItem.MenuItemID,
                    (inventory, menuItem) => new
                    {
                        inventory.InventoryID,
                        inventory.MenuItemID,
                        menuItem.ItemName,
                        inventory.Date,
                        inventory.InitialQuantity,
                        inventory.RemainingQuantity
                    })
                .OrderBy(x => x.ItemName)
                .ToListAsync();

            return Ok(inventories);
        }

        // POST: /api/daily-inventories
        // Chỉ Owner, Admin, Manager được tạo mới (Kitchen bị chặn 403)
        [HttpPost]
        [Authorize(Roles = "Owner,Admin,Manager")]
        public async Task<IActionResult> CreateDailyInventory(
            [FromBody] DailyInventory request)
        {
            if (request.MenuItemID <= 0)
            {
                return BadRequest(new
                {
                    message = "MenuItemID must be greater than zero."
                });
            }

            if (request.InitialQuantity < 0)
            {
                return BadRequest(new
                {
                    message = "Initial quantity cannot be negative."
                });
            }

            var menuItemExists = await _context.MenuItems
                .AnyAsync(x => x.MenuItemID == request.MenuItemID);

            if (!menuItemExists)
            {
                return NotFound(new
                {
                    message = "Menu item not found."
                });
            }

            var selectedDate = request.Date.Date;

            var alreadyExists = await _context.DailyInventories
                .AnyAsync(x =>
                    x.MenuItemID == request.MenuItemID &&
                    x.Date == selectedDate);

            if (alreadyExists)
            {
                return Conflict(new
                {
                    message = "Daily inventory already exists for this menu item and date."
                });
            }

            var inventory = new DailyInventory
            {
                MenuItemID = request.MenuItemID,
                Date = selectedDate,
                InitialQuantity = request.InitialQuantity,
                RemainingQuantity = request.InitialQuantity
            };

            _context.DailyInventories.Add(inventory);

            try
            {
                await _context.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                return Conflict(new
                {
                    message = "Could not create inventory. Check whether a record already exists for this menu item and date."
                });
            }

            return CreatedAtAction(
                nameof(GetDailyInventories),
                new { date = selectedDate.ToString("yyyy-MM-dd") },
                inventory);
        }

        // PUT: /api/daily-inventories/1
        // Chỉ Owner, Admin, Manager được chỉnh sửa (Kitchen bị chặn 403)
        [HttpPut("{id:int}")]
        [Authorize(Roles = "Owner,Admin,Manager")]
        public async Task<IActionResult> UpdateDailyInventory(
            int id,
            [FromBody] DailyInventory request)
        {
            var inventory = await _context.DailyInventories
                .FirstOrDefaultAsync(x => x.InventoryID == id);

            if (inventory == null)
            {
                return NotFound(new
                {
                    message = "Daily inventory not found."
                });
            }

            if (request.InitialQuantity < 0)
            {
                return BadRequest(new
                {
                    message = "Initial quantity cannot be negative."
                });
            }

            var usedQuantity = inventory.InitialQuantity - inventory.RemainingQuantity;

            if (request.InitialQuantity < usedQuantity)
            {
                return BadRequest(new
                {
                    message = $"Initial quantity cannot be less than the {usedQuantity} portions already used."
                });
            }

            inventory.InitialQuantity = request.InitialQuantity;
            inventory.RemainingQuantity = request.InitialQuantity - usedQuantity;

            await _context.SaveChangesAsync();

            return Ok(inventory);
        }
    }
}