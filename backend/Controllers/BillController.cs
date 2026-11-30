using backend.database;
using backend.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RestaurantAPI.Models;

namespace backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class BillController : ControllerBase
    {
        private readonly AppDbContext _context;

        public BillController(AppDbContext context)
        {
            _context = context;
        }

        [HttpGet("pending-orders")]
        public async Task<IActionResult> GetPendingOrders()
        {
            // Lấy tất cả các đơn CHƯA HOÀN TẤT, CHƯA BỊ HỦY và CHƯA CÓ BILL
            var orders = await (from o in _context.Set<Order>()
                                where o.Status != "Completed"
                                   && o.Status != "Cancelled"
                                   && o.Status != "Đã hoàn thành"
                                   && o.Status != "Đã hủy"
                                   && !_context.Bills.Any(b => b.OrderID == o.OrderID)
                                join ot in _context.Set<OrderTable>() on o.OrderID equals ot.OrderID into ots
                                from ot in ots.DefaultIfEmpty()
                                join t in _context.Set<Table>() on ot.TableID equals t.TableID into ts
                                from t in ts.DefaultIfEmpty()
                                orderby o.OrderTime descending
                                select new
                                {
                                    o.OrderID,
                                    o.OrderTime,
                                    o.Status,
                                    TableName = t != null ? t.TableName : "Bàn #" + (ot != null ? ot.TableID.ToString() : "Mang về"),
                                    Items = (from od in _context.Set<OrderDetail>()
                                             where od.OrderID == o.OrderID
                                                && od.Status != "Cancelled" // <-- Lọc bỏ món đã hủy
                                             join m in _context.Set<MenuItem>() on od.MenuItemID equals m.MenuItemID into ms
                                             from m in ms.DefaultIfEmpty()
                                             select new
                                             {
                                                 ItemName = m != null ? m.ItemName : "Món #" + od.MenuItemID,
                                                 od.Quantity,
                                                 od.UnitPrice,
                                                 Total = od.Quantity * od.UnitPrice
                                             }).ToList()
                                }).ToListAsync();

            // Chỉ giữ các đơn còn ít nhất 1 món chưa hủy
            var result = orders
                .Where(o => o.Items.Any())
                .Select(o => new
                {
                    o.OrderID,
                    o.OrderTime,
                    o.Status,
                    o.TableName,
                    Items = o.Items,
                    SubTotal = o.Items.Sum(i => i.Total)
                });

            return Ok(result);
        }

        [HttpGet]
        public async Task<IActionResult> GetAllBills()
        {
            var bills = await (from b in _context.Bills
                               join p in _context.Promotions on b.PromotionID equals p.PromotionID into ps
                               from p in ps.DefaultIfEmpty()
                               orderby b.CreatedAt descending
                               select new
                               {
                                   b.BillID,
                                   b.OrderID,
                                   b.SubTotal,
                                   b.DiscountAmount,
                                   b.TaxAmount,
                                   b.FinalAmount,
                                   b.CreatedAt,
                                   PromotionCode = p != null ? p.Code : null
                               }).ToListAsync();

            return Ok(bills);
        }

        [HttpGet("{id}")]
        public async Task<IActionResult> GetBillDetail(int id)
        {
            var bill = await _context.Bills
                .Include(b => b.Promotion)
                .FirstOrDefaultAsync(b => b.BillID == id);

            if (bill == null) return NotFound(new { message = "Không tìm thấy hóa đơn!" });

            var tableName = await (from ot in _context.Set<OrderTable>()
                                   where ot.OrderID == bill.OrderID
                                   join t in _context.Set<Table>() on ot.TableID equals t.TableID
                                   select t.TableName).FirstOrDefaultAsync() ?? "Mang về / Bàn trống";

            var employee = await _context.Set<Employee>().FindAsync(bill.CreatedBy);
            string cashierName = employee != null ? employee.FullName : "Thu ngân quầy";

            // Chỉ lấy những món KHÔNG bị Cancelled
            var items = await (from od in _context.Set<OrderDetail>()
                               where od.OrderID == bill.OrderID
                                  && od.Status != "Cancelled" // <-- Lọc bỏ món đã hủy
                               join m in _context.Set<MenuItem>() on od.MenuItemID equals m.MenuItemID
                               select new
                               {
                                   m.ItemName,
                                   od.Quantity,
                                   od.UnitPrice,
                                   Total = od.Quantity * od.UnitPrice
                               }).ToListAsync();

            return Ok(new
            {
                bill.BillID,
                InvoiceCode = $"HD-{bill.BillID:D4}",
                bill.OrderID,
                TableName = tableName,
                CashierName = cashierName,
                CreatedAt = bill.CreatedAt,
                bill.SubTotal,
                bill.DiscountAmount,
                bill.TaxAmount,
                bill.FinalAmount,
                Promotion = bill.Promotion != null ? new
                {
                    bill.Promotion.Code,
                    bill.Promotion.PromotionName,
                    bill.Promotion.DiscountType,
                    bill.Promotion.DiscountValue
                } : null,
                Items = items
            });
        }

        [HttpPost]
        public async Task<IActionResult> CreateBill([FromBody] CreateBillDto dto)
        {
            var employeeExists = await _context.Set<Employee>()
                .AnyAsync(employee => employee.EmployeeID == dto.EmployeeID);
            if (!employeeExists)
            {
                return BadRequest(new
                {
                    message = "Nhân viên thanh toán không tồn tại. Vui lòng đăng nhập lại."
                });
            }

            var order = await _context.Set<Order>().FindAsync(dto.OrderID);
            if (order == null)
                return NotFound(new { message = "Không tìm thấy đơn hàng!" });

            if (order.Status == "Cancelled" || order.Status == "Đã hủy")
                return BadRequest(new { message = "Đơn hàng đã bị hủy, không thể thanh toán!" });

            if (order.Status == "Completed" || order.Status == "Đã hoàn thành")
                return BadRequest(new { message = "Đơn hàng này đã hoàn tất!" });

            var billExists = await _context.Bills.AnyAsync(b => b.OrderID == dto.OrderID);
            if (billExists) return BadRequest(new { message = "Đơn hàng này đã được thanh toán!" });

            // Chỉ tính tiền các món chưa bị hủy
            var items = await _context.Set<OrderDetail>()
                .Where(od => od.OrderID == dto.OrderID && od.Status != "Cancelled") // <-- Lọc bỏ món đã hủy
                .ToListAsync();

            if (!items.Any())
                return BadRequest(new { message = "Đơn hàng không còn món nào hợp lệ để thanh toán!" });

            decimal subTotal = items.Sum(i => i.Quantity * i.UnitPrice);
            decimal discountAmount = 0;
            Promotion? promo = null;

            if (!string.IsNullOrWhiteSpace(dto.PromotionCode))
            {
                var now = DateTime.Now;
                promo = await _context.Promotions.FirstOrDefaultAsync(p => p.Code.ToUpper() == dto.PromotionCode.Trim().ToUpper());

                if (promo == null || !promo.IsActive || promo.EndDate < now || promo.Count <= 0)
                {
                    return BadRequest(new { message = "Mã khuyến mãi không hợp lệ, đã hết hạn hoặc hết lượt!" });
                }

                if (subTotal < promo.MinOrderValue)
                {
                    return BadRequest(new { message = $"Đơn hàng chưa đạt giá trị tối thiểu {promo.MinOrderValue:N0} đ!" });
                }

                discountAmount = promo.DiscountType == "Percent"
                    ? (subTotal * promo.DiscountValue) / 100m
                    : promo.DiscountValue;

                if (discountAmount > subTotal) discountAmount = subTotal;

                promo.Count -= 1;
                if (promo.Count <= 0) promo.IsActive = false;
            }

            decimal taxableAmount = subTotal - discountAmount;
            decimal taxAmount = Math.Round(taxableAmount * 0.08m, 0);
            decimal finalAmount = taxableAmount + taxAmount;

            var bill = new Bill
            {
                OrderID = dto.OrderID,
                PromotionID = promo?.PromotionID,
                SubTotal = subTotal,
                DiscountAmount = discountAmount,
                TaxAmount = taxAmount,
                FinalAmount = finalAmount,
                CreatedBy = dto.EmployeeID,
                CreatedAt = DateTime.Now
            };

            _context.Bills.Add(bill);
            order.Status = "Completed";

            await _context.SaveChangesAsync();

            return Ok(new { message = "Tạo hóa đơn thành công!", billID = bill.BillID });
        }
    }

    public class CreateBillDto
    {
        public int OrderID { get; set; }
        public string? PromotionCode { get; set; }
        public int EmployeeID { get; set; }
    }
}