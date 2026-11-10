using System.Data;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.SqlClient;

namespace backend.src.Services.Employee
{
    public static class EmployeeApiExtensions
    {
        public static IServiceCollection AddEmployeeApi(this IServiceCollection services, IConfiguration configuration)
        {
            var connectionString = GetConnectionString(configuration);
            services.AddHttpClient();
            services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
                .AddCookie(options =>
                {
                    options.Cookie.Name = "Restaurant.Api.Session";
                    options.Cookie.HttpOnly = true;
                    options.Cookie.SameSite = SameSiteMode.Lax;
                    options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
                    options.ExpireTimeSpan = TimeSpan.FromHours(8);
                    options.SlidingExpiration = true;
                    options.Events.OnRedirectToLogin = context =>
                    {
                        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                        return Task.CompletedTask;
                    };
                    options.Events.OnRedirectToAccessDenied = context =>
                    {
                        context.Response.StatusCode = StatusCodes.Status403Forbidden;
                        return Task.CompletedTask;
                    };
                    options.Events.OnValidatePrincipal = async context =>
                    {
                        var principal = context.Principal;
                        var identity = principal?.Identity as ClaimsIdentity;
                        var employeeIdValue = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                        if (identity is null || !int.TryParse(employeeIdValue, out var employeeId))
                        {
                            context.RejectPrincipal();
                            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                            return;
                        }

                        const string sql = """
                            SELECT r.RoleName, e.DepartmentID, d.DepartmentName
                            FROM dbo.Employees e
                            INNER JOIN dbo.Accounts a ON a.EmployeeID = e.EmployeeID
                            INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                            LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                            WHERE e.EmployeeID = @EmployeeID AND a.IsActive = 1 AND e.IsActive = 1;
                            """;
                        await using var connection = new SqlConnection(connectionString);
                        await connection.OpenAsync(context.HttpContext.RequestAborted);
                        await using var command = new SqlCommand(sql, connection);
                        command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId;
                        await using var reader = await command.ExecuteReaderAsync(context.HttpContext.RequestAborted);
                        if (!await reader.ReadAsync(context.HttpContext.RequestAborted))
                        {
                            context.RejectPrincipal();
                            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                            return;
                        }

                        var existingRole = identity.FindFirst(ClaimTypes.Role);
                        if (existingRole is not null) identity.RemoveClaim(existingRole);
                        identity.AddClaim(new Claim(ClaimTypes.Role, reader.GetString(0)));
                        foreach (var claimType in new[] { "departmentId", "departmentName" })
                        {
                            var existingClaim = identity.FindFirst(claimType);
                            if (existingClaim is not null) identity.RemoveClaim(existingClaim);
                        }
                        if (!reader.IsDBNull(1))
                        {
                            identity.AddClaim(new Claim("departmentId", reader.GetInt32(1).ToString()));
                            if (!reader.IsDBNull(2))
                                identity.AddClaim(new Claim("departmentName", reader.GetString(2)));
                        }
                    };
                });
            services.AddAuthorization();
            return services;
        }

        public static WebApplication UseEmployeeApi(this WebApplication app)
        {
            var connectionString = GetConnectionString(app.Configuration);
            app.Use(async (context, next) =>
            {
                try
                {
                    await next();
                }
                catch (SqlException exception) when (exception.Number is 2601 or 2627)
                {
                    context.Response.StatusCode = StatusCodes.Status409Conflict;
                    await context.Response.WriteAsJsonAsync(new { message = "An account with the same username, phone number, or email already exists." });
                }
                catch (SqlException exception)
                {
                    app.Logger.LogError(exception, "A database operation failed.");
                    context.Response.StatusCode = StatusCodes.Status500InternalServerError;
                    await context.Response.WriteAsJsonAsync(new { message = "The employee service could not complete the database operation." });
                }
            });

            MapEmployeeEndpoints(app, connectionString);
            return app;
        }

        public static string GetConnectionString(IConfiguration configuration)
        {
            var connectionString = configuration.GetConnectionString("DefaultConnection")
                ?? configuration.GetConnectionString("RestaurantDb");
            return string.IsNullOrWhiteSpace(connectionString)
                ? throw new InvalidOperationException("ConnectionStrings:DefaultConnection is not configured.")
                : connectionString;
        }

        private static void MapEmployeeEndpoints(WebApplication app, string connectionString)
        {
            app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));

            // KITCHEN TICKETS
            app.MapGet("/api/kitchen/tickets", async (HttpContext context, CancellationToken cancellationToken) =>
            {
                var roleName = context.User.FindFirstValue(ClaimTypes.Role);
                if (roleName is not ("Kitchen" or "Staff" or "Manager" or "Owner" or "Admin"))
                    return Results.Forbid();

                const string sql = """
                    SELECT od.OrderDetailID, o.OrderID, mi.ItemName, od.Quantity, od.Note,
                           od.Status, COALESCE((
                               SELECT STRING_AGG(t.TableName, N', ')
                               FROM dbo.OrderTables ot
                               INNER JOIN dbo.Tables t ON t.TableID = ot.TableID
                               WHERE ot.OrderID = o.OrderID
                           ), N'Unassigned') AS TableNames,
                           COALESCE(e.FullName, N'Unknown') AS ServerName,
                           COALESCE(od.OrderTime, o.OrderTime) AS CreatedAt
                    FROM dbo.OrderDetails od
                    INNER JOIN dbo.Orders o ON o.OrderID = od.OrderID
                    INNER JOIN dbo.MenuItems mi ON mi.MenuItemID = od.MenuItemID
                    LEFT JOIN dbo.Employees e ON e.EmployeeID = o.EmployeeID
                    WHERE od.Status IN (N'Chờ chế biến', N'Đang chế biến')
                      AND o.Status <> N'Đã hủy'
                    ORDER BY COALESCE(od.OrderTime, o.OrderTime), o.OrderID, od.OrderDetailID;
                    """;
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                var tickets = new Dictionary<int, KitchenTicketResponse>();
                while (await reader.ReadAsync(cancellationToken))
                {
                    var orderId = reader.GetInt32(1);
                    if (!tickets.TryGetValue(orderId, out var ticket))
                    {
                        ticket = new KitchenTicketResponse(
                            orderId,
                            reader.GetString(6),
                            reader.GetString(7),
                            reader.IsDBNull(8) ? null : reader.GetDateTime(8),
                            []);
                        tickets.Add(orderId, ticket);
                    }

                    ticket.Items.Add(new KitchenTicketItemResponse(
                        reader.GetInt32(0),
                        reader.GetString(2),
                        reader.GetInt32(3),
                        reader.IsDBNull(4) ? null : reader.GetString(4),
                        reader.GetString(5) == "Chờ chế biến" ? "Pending" : "Cooking"));
                }

                return Results.Ok(tickets.Values);
            }).RequireAuthorization();

            // LOGIN API
            app.MapPost("/api/auth/login", async (LoginRequest request, HttpContext context, CancellationToken cancellationToken) =>
            {
                if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrEmpty(request.Password))
                    return Results.Unauthorized();

                const string sql = """
                    SELECT e.EmployeeID, a.Username, e.FullName, e.Email, e.Phone, r.RoleName,
                           e.DepartmentID, d.DepartmentName, a.PasswordHash
                    FROM dbo.Accounts a
                    INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    WHERE (a.Username = @Username OR e.Email = @Username)
                      AND a.IsActive = 1 AND e.IsActive = 1;
                    """;
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@Username", SqlDbType.VarChar, 100).Value = request.Username.Trim();
                int employeeId;
                string username;
                string fullName;
                string? email;
                string phone;
                string roleName;
                int? departmentId;
                string? departmentName;
                await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
                {
                    if (!await reader.ReadAsync(cancellationToken) || !VerifyPassword(request.Password, reader.IsDBNull(8) ? null : reader.GetString(8)))
                        return Results.Unauthorized();
                    employeeId = reader.GetInt32(0);
                    username = reader.GetString(1);
                    fullName = reader.GetString(2);
                    email = reader.IsDBNull(3) ? null : reader.GetString(3);
                    phone = reader.GetString(4);
                    roleName = reader.GetString(5);
                    departmentId = reader.IsDBNull(6) ? null : reader.GetInt32(6);
                    departmentName = reader.IsDBNull(7) ? null : reader.GetString(7);
                }

                var claims = new List<Claim>
                {
                    new(ClaimTypes.NameIdentifier, employeeId.ToString()),
                    new(ClaimTypes.Name, username),
                    new(ClaimTypes.Role, roleName),
                    new("fullName", fullName),
                    new("phone", phone)
                };
                if (email is not null) claims.Add(new Claim(ClaimTypes.Email, email));
                if (departmentId is int assignedDepartmentId)
                {
                    claims.Add(new Claim("departmentId", assignedDepartmentId.ToString()));
                    if (departmentName is not null) claims.Add(new Claim("departmentName", departmentName));
                }

                await context.SignInAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme,
                    new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));

                return Results.Ok(new
                {
                    employeeId,
                    username,
                    fullName,
                    email,
                    phone,
                    roleName,
                    departmentId,
                    departmentName
                });
            });

            app.MapGet("/api/auth/me", (HttpContext context) =>
            {
                var user = context.User;
                if (user.Identity?.IsAuthenticated != true) return Results.Unauthorized();
                return Results.Ok(new
                {
                    employeeId = int.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!),
                    username = user.Identity.Name,
                    fullName = user.FindFirstValue("fullName"),
                    email = user.FindFirstValue(ClaimTypes.Email),
                    phone = user.FindFirstValue("phone"),
                    roleName = user.FindFirstValue(ClaimTypes.Role),
                    departmentId = int.TryParse(user.FindFirstValue("departmentId"), out var departmentId) ? departmentId : (int?)null,
                    departmentName = user.FindFirstValue("departmentName")
                });
            }).RequireAuthorization();

            app.MapPost("/api/auth/logout", async (HttpContext context) =>
            {
                await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                return Results.NoContent();
            });

            // GET EMPLOYEES (STAFF ROSTER)
            app.MapGet("/api/employees", async (
                string? search,
                string? status,
                int? roleId,
                int? departmentId,
                CancellationToken cancellationToken) =>
            {
                const string sql = """
                    SELECT e.EmployeeID, e.FullName, e.Phone, e.Email, e.CreatedAt,
                           e.RoleID, r.RoleName, e.DepartmentID, d.DepartmentName,
                           e.Position, e.IsActive
                    FROM dbo.Employees e
                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    WHERE (@Search IS NULL OR e.FullName LIKE @Search OR e.Phone LIKE @Search OR e.Email LIKE @Search)
                      AND (@RoleID IS NULL OR e.RoleID = @RoleID)
                      AND (@DepartmentID IS NULL OR e.DepartmentID = @DepartmentID)
                      AND (@Status IS NULL OR (@Status = 'Active' AND e.IsActive = 1) OR (@Status = 'Inactive' AND e.IsActive = 0))
                    ORDER BY e.FullName, e.EmployeeID;
                    """;
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@Search", SqlDbType.NVarChar, 202).Value =
                    string.IsNullOrWhiteSpace(search) ? DBNull.Value : $"%{search.Trim()}%";
                command.Parameters.Add("@RoleID", SqlDbType.Int).Value = roleId ?? (object)DBNull.Value;
                command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
                command.Parameters.Add("@Status", SqlDbType.VarChar, 10).Value =
                    status is "Active" or "Inactive" ? status : DBNull.Value;

                var employees = new List<EmployeeResponse>();
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                while (await reader.ReadAsync(cancellationToken))
                {
                    employees.Add(new EmployeeResponse(
                        reader.GetInt32(0),
                        reader.GetString(1),
                        reader.GetString(2),
                        reader.IsDBNull(3) ? null : reader.GetString(3),
                        reader.IsDBNull(4) ? null : reader.GetDateTime(4),
                        reader.GetInt32(5),
                        reader.GetString(6),
                        reader.IsDBNull(7) ? null : reader.GetInt32(7),
                        reader.IsDBNull(8) ? null : reader.GetString(8),
                        reader.IsDBNull(9) ? null : reader.GetString(9),
                        reader.GetBoolean(10) ? "Active" : "Inactive"));
                }
                return Results.Ok(employees);
            });

            app.MapGet("/api/employee-roles", async (CancellationToken cancellationToken) =>
            {
                const string sql = "SELECT RoleID AS roleId, RoleName AS roleName, Description AS description FROM dbo.Roles ORDER BY RoleName;";
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                var roles = new List<object>();
                while (await reader.ReadAsync(cancellationToken))
                {
                    roles.Add(new { roleId = reader.GetInt32(0), roleName = reader.GetString(1), description = reader.IsDBNull(2) ? null : reader.GetString(2) });
                }
                return Results.Ok(roles);
            });

            app.MapGet("/api/departments", async (CancellationToken cancellationToken) =>
            {
                const string sql = "SELECT DepartmentID AS departmentId, DepartmentName AS departmentName FROM dbo.Departments ORDER BY DepartmentName;";
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                var departments = new List<object>();
                while (await reader.ReadAsync(cancellationToken))
                {
                    departments.Add(new { departmentId = reader.GetInt32(0), departmentName = reader.GetString(1) });
                }
                return Results.Ok(departments);
            });
        }

        public static string HashPassword(string password)
        {
            const int iterations = 210_000;
            var salt = RandomNumberGenerator.GetBytes(16);
            var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, 32);
            return $"PBKDF2-SHA256${iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
        }

        public static bool VerifyPassword(string password, string? encodedHash)
        {
            if (string.IsNullOrWhiteSpace(encodedHash)) return false;
            var parts = encodedHash.Split('$');
            if (parts.Length != 4 || parts[0] != "PBKDF2-SHA256" ||
                !int.TryParse(parts[1], out var iterations) || iterations is < 100_000 or > 1_000_000)
                return false;
            try
            {
                var salt = Convert.FromBase64String(parts[2]);
                var expectedHash = Convert.FromBase64String(parts[3]);
                var actualHash = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, expectedHash.Length);
                return CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
            }
            catch { return false; }
        }
    }

    public sealed record LoginRequest(string Username, string Password);
    public sealed record KitchenTicketResponse(int OrderId, string Table, string Server, DateTime? CreatedAt, List<KitchenTicketItemResponse> Items);
    public sealed record KitchenTicketItemResponse(int Id, string Name, int Quantity, string? Note, string Status);
    public sealed record EmployeeResponse(int EmployeeId, string FullName, string Phone, string? Email, DateTime? CreatedAt, int RoleId, string RoleName, int? DepartmentId, string? DepartmentName, string? Position, string Status);
}