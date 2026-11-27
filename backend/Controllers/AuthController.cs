using System.Security.Claims;
using System.Security.Cryptography;
using backend.Models.DTOs;
using backend.Services.Email;
using backend.src.Services.Employee;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using RestaurantAPI.Data;
using RestaurantAPI.Models;

namespace backend.Controllers
{
    [ApiController]
    [Route("api/auth")]
    public class AuthController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IMemoryCache _cache;
        private readonly IEmailService _emailService;
        private readonly ILogger<AuthController> _logger;

        public AuthController(
            AppDbContext context,
            IMemoryCache cache,
            IEmailService emailService,
            ILogger<AuthController> logger)
        {
            _context = context;
            _cache = cache;
            _emailService = emailService;
            _logger = logger;
        }

        // =========================================================================
        // 1. UNIFIED LOGIN API (Supports Customer & All Employee Roles)
        // =========================================================================
        [HttpPost("login")]
        public async Task<IActionResult> Login([FromBody] LoginRequestDto request)
        {
            if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrEmpty(request.Password))
            {
                return BadRequest(new { message = "Username/Email and Password are required." });
            }

            var inputUsername = request.Username.Trim().ToLowerInvariant();

            // 1. Find account in dbo.Accounts by Username or Email in Customers/Employees
            var account = await _context.Accounts
                .AsNoTracking()
                .FirstOrDefaultAsync(a => a.IsActive == true &&
                    (a.Username.ToLower() == inputUsername ||
                     _context.Customers.Any(c => c.AccountID == a.AccountID && c.Email != null && c.Email.ToLower() == inputUsername) ||
                     _context.Employees.Any(e => e.AccountID == a.AccountID && e.Email != null && e.Email.ToLower() == inputUsername)));

            if (account == null)
            {
                return Unauthorized(new { message = "Invalid username or password." });
            }

            // 2. Verify password hash
            if (!EmployeeApiExtensions.VerifyPassword(request.Password, account.PasswordHash))
            {
                return Unauthorized(new { message = "Invalid username or password." });
            }

            var accountType = account.AccountType ?? "Customer";

            // 3. Handle CUSTOMER Login
            if (string.Equals(accountType, "Customer", StringComparison.OrdinalIgnoreCase))
            {
                var customer = await _context.Customers
                    .AsNoTracking()
                    .FirstOrDefaultAsync(c => c.AccountID == account.AccountID);

                var customerId = customer?.CustomerID ?? account.AccountID;
                var fullName = customer?.FullName ?? account.Username;
                var phone = customer?.Phone ?? string.Empty;
                var email = customer?.Email ?? account.Username;
                var rewardPoints = customer?.RewardPoints ?? 0;

                var customerClaims = new List<Claim>
                {
                    new(ClaimTypes.NameIdentifier, customerId.ToString()),
                    new(ClaimTypes.Name, account.Username),
                    new(ClaimTypes.Role, "Customer"),
                    new("accountType", "Customer"),
                    new("accountId", account.AccountID.ToString()),
                    new("fullName", fullName),
                    new("phone", phone)
                };
                if (!string.IsNullOrEmpty(email)) customerClaims.Add(new Claim(ClaimTypes.Email, email));

                await HttpContext.SignInAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme,
                    new ClaimsPrincipal(new ClaimsIdentity(customerClaims, CookieAuthenticationDefaults.AuthenticationScheme)));

                return Ok(new
                {
                    id = customerId,
                    customerId,
                    accountId = account.AccountID,
                    username = account.Username,
                    fullName,
                    email,
                    phone,
                    roleName = "Customer",
                    accountType = "Customer",
                    rewardPoints
                });
            }

            // 4. Handle EMPLOYEE Login (Manager, Staff, Kitchen, Admin, Owner)
            var employee = await _context.Employees
                .AsNoTracking()
                .Include(e => e.Role)
                .Include(e => e.Department)
                .FirstOrDefaultAsync(e => (e.AccountID == account.AccountID || e.EmployeeID == account.AccountID) && e.IsActive);

            var employeeId = employee?.EmployeeID ?? account.AccountID;
            var empFullName = employee?.FullName ?? account.Username;
            var empPhone = employee?.Phone ?? string.Empty;
            var empEmail = employee?.Email;
            var roleName = employee?.Role?.RoleName ?? "Staff";
            var departmentId = employee?.DepartmentID;
            var departmentName = employee?.Department?.DepartmentName;

            var empClaims = new List<Claim>
            {
                new(ClaimTypes.NameIdentifier, employeeId.ToString()),
                new(ClaimTypes.Name, account.Username),
                new(ClaimTypes.Role, roleName),
                new("accountType", "Employee"),
                new("accountId", account.AccountID.ToString()),
                new("fullName", empFullName),
                new("phone", empPhone)
            };
            if (!string.IsNullOrEmpty(empEmail)) empClaims.Add(new Claim(ClaimTypes.Email, empEmail));
            if (departmentId.HasValue)
            {
                empClaims.Add(new Claim("departmentId", departmentId.Value.ToString()));
                if (!string.IsNullOrEmpty(departmentName)) empClaims.Add(new Claim("departmentName", departmentName));
            }

            await HttpContext.SignInAsync(
                CookieAuthenticationDefaults.AuthenticationScheme,
                new ClaimsPrincipal(new ClaimsIdentity(empClaims, CookieAuthenticationDefaults.AuthenticationScheme)));

            return Ok(new
            {
                id = employeeId,
                employeeId,
                accountId = account.AccountID,
                username = account.Username,
                fullName = empFullName,
                email = empEmail,
                phone = empPhone,
                roleName,
                accountType = "Employee",
                departmentId,
                departmentName
            });
        }

        // =========================================================================
        // 2. GET CURRENT AUTHENTICATED USER SESSION
        // =========================================================================
        [HttpGet("me")]
        public IActionResult GetCurrentUser()
        {
            if (User.Identity?.IsAuthenticated != true)
            {
                return Unauthorized(new { message = "User is not authenticated." });
            }

            var accountType = User.FindFirstValue("accountType") ?? "Employee";
            var idString = User.FindFirstValue(ClaimTypes.NameIdentifier);
            int.TryParse(idString, out var id);

            return Ok(new
            {
                id,
                employeeId = accountType == "Employee" ? (int?)id : null,
                customerId = accountType == "Customer" ? (int?)id : null,
                username = User.Identity?.Name,
                fullName = User.FindFirstValue("fullName"),
                email = User.FindFirstValue(ClaimTypes.Email),
                phone = User.FindFirstValue("phone"),
                roleName = User.FindFirstValue(ClaimTypes.Role),
                accountType,
                departmentId = int.TryParse(User.FindFirstValue("departmentId"), out var departmentId) ? departmentId : (int?)null,
                departmentName = User.FindFirstValue("departmentName")
            });
        }

        // =========================================================================
        // 3. LOGOUT API
        // =========================================================================
        [HttpPost("logout")]
        public async Task<IActionResult> Logout()
        {
            await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return NoContent();
        }

        // =========================================================================
        // 4. CUSTOMER REGISTRATION - STEP 1: SEND OTP EMAIL
        // =========================================================================
        [HttpPost("send-otp")]
        public async Task<IActionResult> SendOtp([FromBody] SendOtpRequestDto request)
        {
            if (!ModelState.IsValid)
            {
                var errors = ModelState.Values
                    .SelectMany(v => v.Errors)
                    .Select(e => e.ErrorMessage)
                    .ToList();
                return BadRequest(new { message = string.Join(" ", errors) });
            }

            var cleanEmail = request.Email.Trim().ToLowerInvariant();
            var cleanPhone = request.Phone.Trim();

            // Validate phone number format explicitly
            if (!System.Text.RegularExpressions.Regex.IsMatch(cleanPhone, @"^(0[3|5|7|8|9])[0-9]{8}$"))
            {
                return BadRequest(new { message = "Invalid phone number format. Must be a 10-digit phone number starting with 0 (e.g. 0901234567)." });
            }

            // Check duplicate Email in Accounts or Customers
            var emailExistsInAccount = await _context.Accounts.AnyAsync(a => a.Username.ToLower() == cleanEmail);
            var emailExistsInCustomer = await _context.Customers.AnyAsync(c => c.Email != null && c.Email.ToLower() == cleanEmail);
            if (emailExistsInAccount || emailExistsInCustomer)
            {
                return BadRequest(new { message = "This email address is already registered in the system!" });
            }

            // Check duplicate Phone in Customers
            var phoneExists = await _context.Customers.AnyAsync(c => c.Phone == cleanPhone);
            if (phoneExists)
            {
                return BadRequest(new { message = "This phone number is already registered by another account!" });
            }

            // Generate random 6-digit OTP code
            var otpCode = RandomNumberGenerator.GetInt32(100000, 999999).ToString();

            // Store registration payload + OTP in Cache for 5 minutes
            var cacheKey = $"Register_OTP_{cleanEmail}";
            var cacheData = new TempRegisterData
            {
                FullName = request.FullName.Trim(),
                Phone = cleanPhone,
                Email = cleanEmail,
                Password = request.Password,
                OtpCode = otpCode,
                CreatedAt = DateTime.UtcNow
            };

            _cache.Set(cacheKey, cacheData, TimeSpan.FromMinutes(5));

            // Send OTP Email
            try
            {
                await _emailService.SendRegisterOtpEmailAsync(cleanEmail, request.FullName.Trim(), otpCode);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to send OTP email to {Email}", cleanEmail);
                return StatusCode(500, new { message = $"Unable to send OTP email to {cleanEmail}. Please check the email address or try again later!" });
            }

            return Ok(new
            {
                message = "An OTP verification code has been sent to your email. The code is valid for 5 minutes.",
                email = cleanEmail
            });
        }

        // =========================================================================
        // 5. CUSTOMER REGISTRATION - STEP 2: VERIFY OTP & CREATE ACCOUNT
        // =========================================================================
        [HttpPost("verify-otp-register")]
        public async Task<IActionResult> VerifyOtpAndRegister([FromBody] VerifyOtpRegisterDto request)
        {
            if (!ModelState.IsValid)
            {
                var errors = ModelState.Values
                    .SelectMany(v => v.Errors)
                    .Select(e => e.ErrorMessage)
                    .ToList();
                return BadRequest(new { message = string.Join(" ", errors) });
            }

            var cleanEmail = request.Email.Trim().ToLowerInvariant();
            var cleanOtp = request.Otp.Trim();
            var cacheKey = $"Register_OTP_{cleanEmail}";

            if (!_cache.TryGetValue<TempRegisterData>(cacheKey, out var tempData) || tempData == null)
            {
                return BadRequest(new { message = "The OTP code has expired (valid for 5 minutes) or does not exist. Please click Resend OTP to get a new code!" });
            }

            if (tempData.OtpCode != cleanOtp)
            {
                return BadRequest(new { message = "Incorrect OTP code. Please check your email inbox and try again!" });
            }

            var emailExists = await _context.Accounts.AnyAsync(a => a.Username.ToLower() == cleanEmail);
            if (emailExists)
            {
                _cache.Remove(cacheKey);
                return BadRequest(new { message = "This email address is already registered!" });
            }

            using var transaction = await _context.Database.BeginTransactionAsync();
            try
            {
                var passwordHash = EmployeeApiExtensions.HashPassword(tempData.Password);

                var account = new Account
                {
                    Username = cleanEmail,
                    PasswordHash = passwordHash,
                    AccountType = "Customer",
                    IsActive = true,
                    CreatedAt = DateTime.Now
                };

                _context.Accounts.Add(account);
                await _context.SaveChangesAsync();

                var customer = new Customer
                {
                    AccountID = account.AccountID,
                    FullName = tempData.FullName,
                    Phone = tempData.Phone,
                    Email = cleanEmail,
                    RewardPoints = 0,
                    CreatedAt = DateTime.Now
                };

                _context.Customers.Add(customer);
                await _context.SaveChangesAsync();

                await transaction.CommitAsync();

                _cache.Remove(cacheKey);

                return Ok(new
                {
                    message = "Account created successfully! You can now sign in with your credentials.",
                    customerID = customer.CustomerID,
                    email = cleanEmail
                });
            }
            catch (Exception ex)
            {
                await transaction.RollbackAsync();
                var detailError = ex.InnerException?.Message ?? ex.Message;
                _logger.LogError(ex, "Error registering customer for email {Email}: {Detail}", cleanEmail, detailError);
                return StatusCode(500, new { message = $"Database error: {detailError}" });
            }
        }
    }

    public class LoginRequestDto
    {
        public string Username { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
    }

    public class TempRegisterData
    {
        public string FullName { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
        public string OtpCode { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
    }
}
