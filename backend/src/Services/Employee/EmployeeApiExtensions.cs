using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.SqlClient;
using System.Data;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;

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
                        var accountType = principal?.FindFirstValue("accountType");
                        var accountIdValue = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                        if (identity is null || !int.TryParse(accountIdValue, out var accountId))
                        {
                            context.RejectPrincipal();
                            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                            return;
                        }

                        if (accountType == "Customer")
                        {
                            const string customerSql = """
                                SELECT c.CustomerID, a.Username, c.FullName, c.Email, c.Phone
                                FROM dbo.Customers c
                                INNER JOIN dbo.Accounts a ON a.AccountID = c.AccountID
                                WHERE c.CustomerID = @CustomerID
                                  AND a.AccountType = 'Customer'
                                  AND a.IsActive = 1;
                                """;
                            await using var customerConnection = new SqlConnection(connectionString);
                            await customerConnection.OpenAsync(context.HttpContext.RequestAborted);
                            await using var customerCommand = new SqlCommand(customerSql, customerConnection);
                            customerCommand.Parameters.Add("@CustomerID", SqlDbType.Int).Value = accountId;
                            await using var customerReader = await customerCommand.ExecuteReaderAsync(context.HttpContext.RequestAborted);
                            if (!await customerReader.ReadAsync(context.HttpContext.RequestAborted))
                            {
                                context.RejectPrincipal();
                                await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                                return;
                            }

                            UpdateClaim(identity, ClaimTypes.Role, "Customer");
                            UpdateClaim(identity, ClaimTypes.Name, customerReader.GetString(1));
                            UpdateClaim(identity, "fullName", customerReader.GetString(2));
                            UpdateClaim(identity, "phone", customerReader.GetString(4));
                            UpdateClaim(identity, ClaimTypes.Email, customerReader.IsDBNull(3) ? null : customerReader.GetString(3));
                            return;
                        }

                        if (accountType != "Employee")
                        try
                        {
                            var principal = context.Principal;
                            var identity = principal?.Identity as ClaimsIdentity;
                            var idValue = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                            var accountType = principal?.FindFirstValue("accountType") ?? "Employee";

                        const string sql = """
                            SELECT r.RoleName, e.DepartmentID, d.DepartmentName
                            FROM dbo.Employees e
                            INNER JOIN dbo.Accounts a ON a.EmployeeID = e.EmployeeID
                            INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                            LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                            WHERE e.EmployeeID = @EmployeeID AND a.AccountType = 'Employee'
                              AND a.IsActive = 1 AND e.IsActive = 1;
                            """;
                        await using var connection = new SqlConnection(connectionString);
                        await connection.OpenAsync(context.HttpContext.RequestAborted);
                        await using var command = new SqlCommand(sql, connection);
                        command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = accountId;
                        await using var reader = await command.ExecuteReaderAsync(context.HttpContext.RequestAborted);
                        if (!await reader.ReadAsync(context.HttpContext.RequestAborted))
                        {
                            context.RejectPrincipal();
                            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                            return;
                        }
                            if (identity is null || !int.TryParse(idValue, out var id))
                            {
                                context.RejectPrincipal();
                                await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                                return;
                            }

                            await using var connection = new SqlConnection(connectionString);
                            await connection.OpenAsync(context.HttpContext.RequestAborted);

                            if (string.Equals(accountType, "Customer", StringComparison.OrdinalIgnoreCase))
                            {
                                const string customerSql = """
                                    SELECT c.CustomerID
                                    FROM dbo.Customers c
                                    INNER JOIN dbo.Accounts a ON a.AccountID = c.AccountID
                                    WHERE c.CustomerID = @CustomerID AND a.IsActive = 1;
                                    """;
                                await using var command = new SqlCommand(customerSql, connection);
                                command.Parameters.Add("@CustomerID", SqlDbType.Int).Value = id;
                                await using var reader = await command.ExecuteReaderAsync(context.HttpContext.RequestAborted);
                                if (!await reader.ReadAsync(context.HttpContext.RequestAborted))
                                {
                                    context.RejectPrincipal();
                                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                                    return;
                                }
                            }
                            else
                            {
                                // 👉 KHỚP 100% VỚI DATABASE MỚI: e.AccountID = a.AccountID
                                const string employeeSql = """
                                    SELECT r.RoleName, e.DepartmentID, d.DepartmentName
                                    FROM dbo.Employees e
                                    INNER JOIN dbo.Accounts a ON a.AccountID = e.AccountID
                                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                                    WHERE e.EmployeeID = @EmployeeID AND a.IsActive = 1 AND e.IsActive = 1;
                                    """;
                                await using var command = new SqlCommand(employeeSql, connection);
                                command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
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
                            }
                        }
                        catch
                        {
                            context.RejectPrincipal();
                            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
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
                    await context.Response.WriteAsJsonAsync(new { message = "The authentication service could not complete the database operation." });
                }
            });

            MapEmployeeEndpoints(app, connectionString);
            ShiftManagementApi.Map(app, connectionString);
            AccountManagementApi.Map(app, connectionString);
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

            app.MapGet("/api/accounts", async (
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var roleName = context.User.FindFirstValue(ClaimTypes.Role);
                var isElevated = IsElevatedRole(roleName);
                if (!isElevated && roleName != "Manager") return Results.Forbid();

                var departmentId = GetDepartmentId(context.User);
                if (roleName == "Manager" && departmentId is null)
                    return Results.Problem(
                        "Assign this Manager to a department before managing accounts.",
                        statusCode: StatusCodes.Status403Forbidden);

                const string sql = """
                    SELECT e.EmployeeID, 'Employee' AS AccountType, a.Username, e.FullName, e.Email, e.Phone,
                           r.RoleName, CONVERT(bit, CASE WHEN e.IsActive = 1 AND a.IsActive = 1 THEN 1 ELSE 0 END),
                           e.CreatedAt, e.DepartmentID, d.DepartmentName
                    FROM dbo.Employees e
                    INNER JOIN dbo.Accounts a ON a.EmployeeID = e.EmployeeID
                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    WHERE @IsElevated = 1 OR (e.DepartmentID = @DepartmentID AND r.RoleName IN (N'Staff', N'Kitchen'))
                    UNION ALL
                    SELECT c.CustomerID, 'Customer', COALESCE(c.Username, ''), c.FullName, c.Email, c.Phone,
                           'Customer', c.IsActive, c.CreatedAt, CAST(NULL AS int), CAST(NULL AS nvarchar(100))
                    FROM dbo.Customers c
                    WHERE @IsElevated = 1
                    ORDER BY AccountType, FullName;
                    """;
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = isElevated;
                command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                var accounts = new List<object>();
                while (await reader.ReadAsync(cancellationToken))
                {
                    accounts.Add(new
                    {
                        accountId = reader.GetInt32(0),
                        accountType = reader.GetString(1),
                        username = reader.GetString(2),
                        fullName = reader.GetString(3),
                        email = reader.IsDBNull(4) ? null : reader.GetString(4),
                        phone = reader.GetString(5),
                        roleName = reader.GetString(6),
                        status = reader.GetBoolean(7) ? "Active" : "Inactive",
                        createdAt = reader.IsDBNull(8) ? (DateTime?)null : reader.GetDateTime(8),
                        departmentId = reader.IsDBNull(9) ? (int?)null : reader.GetInt32(9),
                        departmentName = reader.IsDBNull(10) ? null : reader.GetString(10)
                    });
                }

                return Results.Ok(accounts);
            }).RequireAuthorization();

            app.MapPost("/api/auth/customer/register", async (
                CustomerRegistrationRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var fullName = request.FullName?.Trim();
                var email = request.Email?.Trim();
                var phone = request.Phone?.Trim();
                if (string.IsNullOrWhiteSpace(fullName) || fullName.Length > 100)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["fullName"] = ["Enter a name between 1 and 100 characters."]
                    });
                if (string.IsNullOrWhiteSpace(email) || email.Length > 50 ||
                    !System.Net.Mail.MailAddress.TryCreate(email, out _))
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["email"] = ["Enter a valid email address."]
                    });
                if (string.IsNullOrWhiteSpace(phone) || phone.Length > 15)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["phone"] = ["Enter a phone number no longer than 15 characters."]
                    });
                if (string.IsNullOrEmpty(request.Password) || request.Password.Length < 8 || request.Password.Length > 128)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["password"] = ["Password must be between 8 and 128 characters."]
                    });

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = await connection.BeginTransactionAsync(
                    IsolationLevel.Serializable,
                    cancellationToken);

                const string existingSql = """
                    SELECT CASE WHEN
                        EXISTS (SELECT 1 FROM dbo.Accounts WITH (UPDLOCK, HOLDLOCK) WHERE Username = @Username)
                        OR EXISTS (SELECT 1 FROM dbo.Customers WITH (UPDLOCK, HOLDLOCK) WHERE Email = @Email)
                        OR EXISTS (SELECT 1 FROM dbo.Customers WITH (UPDLOCK, HOLDLOCK) WHERE Phone = @Phone)
                    THEN 1 ELSE 0 END;
                    """;
                await using (var existingCommand = new SqlCommand(existingSql, connection, (SqlTransaction)transaction))
                {
                    existingCommand.Parameters.Add("@Username", SqlDbType.VarChar, 50).Value = email;
                    existingCommand.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value = email;
                    existingCommand.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = phone;
                    if (Convert.ToInt32(await existingCommand.ExecuteScalarAsync(cancellationToken)) == 1)
                        return Results.Conflict(new { message = "An account with this email or phone number already exists." });
                }

                var passwordHash = HashPassword(request.Password);
                const string accountSql = """
                    INSERT INTO dbo.Accounts (Username, PasswordHash, AccountType, IsActive)
                    OUTPUT INSERTED.AccountID
                    VALUES (@Username, @PasswordHash, 'Customer', 1);
                    """;
                int accountId;
                await using (var accountCommand = new SqlCommand(accountSql, connection, (SqlTransaction)transaction))
                {
                    accountCommand.Parameters.Add("@Username", SqlDbType.VarChar, 50).Value = email;
                    accountCommand.Parameters.Add("@PasswordHash", SqlDbType.VarChar, 255).Value = passwordHash;
                    accountId = Convert.ToInt32(await accountCommand.ExecuteScalarAsync(cancellationToken));
                }

                const string customerSql = """
                    INSERT INTO dbo.Customers (AccountID, FullName, Phone, Email, RewardPoints)
                    OUTPUT INSERTED.CustomerID
                    VALUES (@AccountID, @FullName, @Phone, @Email, 0);
                    """;
                int customerId;
                await using (var customerCommand = new SqlCommand(customerSql, connection, (SqlTransaction)transaction))
                {
                    customerCommand.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    customerCommand.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = fullName;
                    customerCommand.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = phone;
                    customerCommand.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value = email;
                    customerId = Convert.ToInt32(await customerCommand.ExecuteScalarAsync(cancellationToken));
                }

                await transaction.CommitAsync(cancellationToken);
                var claims = new List<Claim>
                {
                    new(ClaimTypes.NameIdentifier, customerId.ToString()),
                    new(ClaimTypes.Name, email),
                    new(ClaimTypes.Role, "Customer"),
                    new("accountType", "Customer"),
                    new("fullName", fullName),
                    new("phone", phone),
                    new(ClaimTypes.Email, email)
                };
                await context.SignInAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme,
                    new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));

                return Results.Created("/api/auth/me", new
                {
                    customerId,
                    username = email,
                    fullName,
                    email,
                    phone,
                    roleName = "Customer"
                });
            });

            // KITCHEN TICKETS
            // 1. KITCHEN TICKETS (STATUS TIẾNG ANH)
            app.MapGet("/api/kitchen/tickets", async (HttpContext context, CancellationToken cancellationToken) =>
            {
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
                    WHERE od.Status IN ('Pending', 'Cooking')
                      AND o.Status <> 'Cancelled'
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
                        reader.GetString(5)));
                }

                return Results.Ok(tickets.Values);
            });

            // 2. CẬP NHẬT TRẠNG THÁI MÓN BẾP (STATUS TIẾNG ANH: Cooking -> Ready)
            app.MapPatch("/api/kitchen/items/{id:int}/status", async (
                int id,
                KitchenItemStatusRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var (currentStatus, nextStatus) = request.Status switch
                {
                    "Cooking" => ("Pending", "Cooking"),
                    "Ready" => ("Cooking", "Ready"),
                    _ => ((string?)null, (string?)null)
                };

                const string sql = """
                    SELECT e.EmployeeID, a.Username, e.FullName, e.Email, e.Phone, r.RoleName,
                           e.DepartmentID, d.DepartmentName, a.PasswordHash
                    FROM dbo.Accounts a
                    INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    WHERE a.AccountType = 'Employee'
                      AND (a.Username = @Username OR e.Email = @Username)
                      AND a.IsActive = 1 AND e.IsActive = 1;
                if (currentStatus is null || nextStatus is null)
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["status"] = ["Status must be Cooking or Ready."]
                    });
                }

                const string updateSql = """
                    UPDATE od
                    SET Status = @NextStatus
                    FROM dbo.OrderDetails od
                    INNER JOIN dbo.Orders o ON o.OrderID = od.OrderID
                    WHERE od.OrderDetailID = @OrderDetailID
                      AND od.Status = @CurrentStatus
                      AND o.Status <> 'Cancelled';
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(updateSql, connection);
                command.Parameters.Add("@NextStatus", SqlDbType.NVarChar, 50).Value = nextStatus;
                command.Parameters.Add("@CurrentStatus", SqlDbType.NVarChar, 50).Value = currentStatus;
                command.Parameters.Add("@OrderDetailID", SqlDbType.Int).Value = id;

                if (await command.ExecuteNonQueryAsync(cancellationToken) == 1)
                    return Results.NoContent();

                return Results.NotFound(new { message = "Item not found or already changed status." });
            });

            // 3. LOGIN API (HỖ TRỢ ĐĂNG NHẬP CẢ NHÂN VIÊN VÀ KHÁCH HÀNG)
            app.MapPost("/api/auth/login", async (LoginRequest request, HttpContext context, CancellationToken cancellationToken) =>
            {
                if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrEmpty(request.Password))
                    return Results.Unauthorized();

                try
                {
                    const string sql = """
                        SELECT a.AccountID, a.Username, a.PasswordHash, a.AccountType,
                               e.EmployeeID, e.FullName, e.Phone, e.Email, r.RoleName, e.DepartmentID, d.DepartmentName,
                               c.CustomerID, c.FullName AS CustName, c.Phone AS CustPhone, c.Email AS CustEmail
                        FROM dbo.Accounts a
                        LEFT JOIN dbo.Employees e ON e.AccountID = a.AccountID
                        LEFT JOIN dbo.Roles r ON r.RoleID = e.RoleID
                        LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                        LEFT JOIN dbo.Customers c ON c.AccountID = a.AccountID
                        WHERE (a.Username = @Username OR e.Email = @Username OR c.Email = @Username)
                          AND a.IsActive = 1;
                        """;

                    await using var connection = new SqlConnection(connectionString);
                    await connection.OpenAsync(cancellationToken);
                    await using var command = new SqlCommand(sql, connection);
                    command.Parameters.Add("@Username", SqlDbType.VarChar, 100).Value = request.Username.Trim();

                    await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                    if (!await reader.ReadAsync(cancellationToken))
                    {
                        return Results.Unauthorized();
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
                claims.Add(new Claim("accountType", "Employee"));
                if (departmentId is int assignedDepartmentId)
                {
                    claims.Add(new Claim("departmentId", assignedDepartmentId.ToString()));
                    if (departmentName is not null) claims.Add(new Claim("departmentName", departmentName));
                }
                    var passwordHash = reader.IsDBNull(2) ? null : reader.GetString(2);
                    if (!VerifyPassword(request.Password, passwordHash))
                    {
                        return Results.Unauthorized();
                    }

                    int accountId = reader.GetInt32(0);
                    string username = reader.GetString(1);
                    string accountType = reader.GetString(3);

                    int targetId;
                    string fullName;
                    string phone;
                    string? email;
                    string roleName;
                    int? departmentId = null;
                    string? departmentName = null;

                    if (accountType == "Customer")
                    {
                        targetId = reader.IsDBNull(11) ? accountId : reader.GetInt32(11);
                        fullName = reader.IsDBNull(12) ? username : reader.GetString(12);
                        phone = reader.IsDBNull(13) ? "" : reader.GetString(13);
                        email = reader.IsDBNull(14) ? null : reader.GetString(14);
                        roleName = "Customer";
                    }
                    else // Employee
                    {
                        targetId = reader.IsDBNull(4) ? accountId : reader.GetInt32(4);
                        fullName = reader.IsDBNull(5) ? username : reader.GetString(5);
                        phone = reader.IsDBNull(6) ? "" : reader.GetString(6);
                        email = reader.IsDBNull(7) ? null : reader.GetString(7);
                        roleName = reader.IsDBNull(8) ? "Staff" : reader.GetString(8);
                        departmentId = reader.IsDBNull(9) ? null : reader.GetInt32(9);
                        departmentName = reader.IsDBNull(10) ? null : reader.GetString(10);
                    }

                    var claims = new List<Claim>
                    {
                        new(ClaimTypes.NameIdentifier, targetId.ToString()),
                        new(ClaimTypes.Name, username),
                        new(ClaimTypes.Role, roleName),
                        new("accountType", accountType),
                        new("fullName", fullName),
                        new("phone", phone)
                    };

                    if (!string.IsNullOrEmpty(email)) claims.Add(new Claim(ClaimTypes.Email, email));
                    if (departmentId.HasValue)
                    {
                        claims.Add(new Claim("departmentId", departmentId.Value.ToString()));
                        if (!string.IsNullOrEmpty(departmentName)) claims.Add(new Claim("departmentName", departmentName));
                    }

                    await context.SignInAsync(
                        CookieAuthenticationDefaults.AuthenticationScheme,
                        new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));

                    return Results.Ok(new
                    {
                        employeeId = targetId,
                        username,
                        fullName,
                        email,
                        phone,
                        roleName,
                        accountType,
                        departmentId,
                        departmentName
                    });
                }
                catch (Exception ex)
                {
                    app.Logger.LogError(ex, "Lỗi đăng nhập: {Message}", ex.Message);
                    return Results.Problem(detail: ex.Message, statusCode: StatusCodes.Status500InternalServerError);
                }
            });

            app.MapPost("/api/auth/customer/login", async (
                LoginRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrEmpty(request.Password))
                    return Results.Unauthorized();

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                const string customerSql = """
                    SELECT c.CustomerID, a.Username, c.FullName, c.Email, c.Phone, a.PasswordHash
                    FROM dbo.Accounts a
                    INNER JOIN dbo.Customers c ON c.AccountID = a.AccountID
                    WHERE a.AccountType = 'Customer'
                      AND (a.Username = @Username OR c.Email = @Username)
                      AND a.IsActive = 1;
                    """;
                await using var command = new SqlCommand(customerSql, connection);
                command.Parameters.Add("@Username", SqlDbType.VarChar, 100).Value = request.Username.Trim();
                int customerId;
                string username;
                string fullName;
                string? email;
                string phone;
                await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
                {
                    if (!await reader.ReadAsync(cancellationToken) ||
                        !VerifyPassword(request.Password, reader.IsDBNull(5) ? null : reader.GetString(5)))
                        return Results.Unauthorized();
                    customerId = reader.GetInt32(0);
                    username = reader.GetString(1);
                    fullName = reader.GetString(2);
                    email = reader.IsDBNull(3) ? null : reader.GetString(3);
                    phone = reader.GetString(4);
                }

                var claims = new List<Claim>
                {
                    new(ClaimTypes.NameIdentifier, customerId.ToString()),
                    new(ClaimTypes.Name, username),
                    new(ClaimTypes.Role, "Customer"),
                    new("accountType", "Customer"),
                    new("fullName", fullName),
                    new("phone", phone)
                };
                if (email is not null) claims.Add(new Claim(ClaimTypes.Email, email));
                await context.SignInAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme,
                    new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));

                return Results.Ok(new
                {
                    customerId,
                    username,
                    fullName,
                    email,
                    phone,
                    roleName = "Customer"
                });
            });

            // 4. API AUTH ME & LOGOUT
            app.MapGet("/api/auth/me", (HttpContext context) =>
            {
                var user = context.User;
                if (user.Identity?.IsAuthenticated != true) return Results.Unauthorized();
                if (user.FindFirstValue("accountType") == "Customer")
                {
                    return Results.Ok(new
                    {
                        customerId = int.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!),
                        username = user.Identity.Name,
                        fullName = user.FindFirstValue("fullName"),
                        email = user.FindFirstValue(ClaimTypes.Email),
                        phone = user.FindFirstValue("phone"),
                        roleName = user.FindFirstValue(ClaimTypes.Role)
                    });
                }
                return Results.Ok(new
                {
                    employeeId = int.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!),
                    username = user.Identity.Name,
                    fullName = user.FindFirstValue("fullName"),
                    email = user.FindFirstValue(ClaimTypes.Email),
                    phone = user.FindFirstValue("phone"),
                    roleName = user.FindFirstValue(ClaimTypes.Role),
                    accountType = user.FindFirstValue("accountType"),
                    departmentId = int.TryParse(user.FindFirstValue("departmentId"), out var departmentId) ? departmentId : (int?)null,
                    departmentName = user.FindFirstValue("departmentName")
                });
            }).RequireAuthorization();

            app.MapPost("/api/auth/logout", async (HttpContext context) =>
            {
                await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                return Results.NoContent();
            });

            // 5. API SERVING ORDERS (PHỤC VỤ MÓN)
            app.MapGet("/api/serving/orders", async (CancellationToken cancellationToken) =>
            {
                const string sql = """
                    SELECT o.OrderID,
                           COALESCE((
                               SELECT STRING_AGG(t.TableName, N', ')
                               FROM dbo.OrderTables ot
                               INNER JOIN dbo.Tables t ON t.TableID = ot.TableID
                               WHERE ot.OrderID = o.OrderID
                           ), N'Mang về / Bàn trống') AS TableName,
                           COALESCE(e.FullName, N'Nhân viên') AS ServerName,
                           o.Status AS OrderStatus,
                           o.OrderTime,
                           od.OrderDetailID,
                           mi.ItemName,
                           od.Quantity,
                           od.Status AS ItemStatus
                    FROM dbo.Orders o
                    INNER JOIN dbo.OrderDetails od ON od.OrderID = o.OrderID
                    INNER JOIN dbo.MenuItems mi ON mi.MenuItemID = od.MenuItemID
                    LEFT JOIN dbo.Employees e ON e.EmployeeID = o.EmployeeID
                    WHERE o.Status = 'Serving'
                      AND od.Status <> 'Cancelled'
                    ORDER BY o.OrderTime DESC, od.OrderDetailID;
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);

                var ordersDict = new Dictionary<int, ServingOrderResponse>();

                while (await reader.ReadAsync(cancellationToken))
                {
                    var orderId = reader.GetInt32(0);
                    if (!ordersDict.TryGetValue(orderId, out var servingOrder))
                    {
                        var orderTime = reader.IsDBNull(4) ? DateTime.Now : reader.GetDateTime(4);
                        servingOrder = new ServingOrderResponse(
                            orderId,
                            reader.GetString(1),
                            reader.GetString(2),
                            reader.GetString(3),
                            orderTime.ToString("HH:mm"),
                            new List<ServingItemResponse>());
                        ordersDict.Add(orderId, servingOrder);
                    }

                    var itemStatus = reader.GetString(8);
                    servingOrder.Items.Add(new ServingItemResponse(
                        reader.GetInt32(5),
                        reader.GetString(6),
                        reader.GetInt32(7),
                        itemStatus,
                        itemStatus == "Served"));
                }

                return Results.Ok(ordersDict.Values);
            });

            // BẬT / TẮT TRẠNG THÁI MÓN ĐÃ BƯNG (SERVED)
            app.MapPatch("/api/serving/items/{id:int}/toggle", async (int id, CancellationToken cancellationToken) =>
            {
                const string sql = """
                    UPDATE dbo.OrderDetails
                    SET Status = CASE WHEN Status = 'Served' THEN 'Ready' ELSE 'Served' END
                    WHERE OrderDetailID = @OrderDetailID;
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@OrderDetailID", SqlDbType.Int).Value = id;

                return await command.ExecuteNonQueryAsync(cancellationToken) > 0
                    ? Results.NoContent()
                    : Results.NotFound();
            });

            // ĐÁNH DẤU TẤT CẢ MÓN ĐÃ LÊN HẾT (FIX LỖI 404)
            app.MapPost("/api/serving/orders/{id:int}/mark-all-served", async (int id, CancellationToken cancellationToken) =>
            {
                const string sql = """
                    UPDATE dbo.OrderDetails
                    SET Status = 'Served'
                    WHERE OrderID = @OrderID AND Status <> 'Cancelled';
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@OrderID", SqlDbType.Int).Value = id;

                await command.ExecuteNonQueryAsync(cancellationToken);
                return Results.NoContent();
            });

            // HOÀN TẤT PHỤC VỤ BÀN (CHUYỂN ĐƠN SANG 'Pending' CHỜ THU NGÂN TÍNH TIỀN)
            app.MapPost("/api/serving/orders/{id:int}/complete", async (int id, CancellationToken cancellationToken) =>
            {
                const string sql = """
                    UPDATE dbo.OrderDetails
                    SET Status = 'Served'
                    WHERE OrderID = @OrderID AND Status <> 'Cancelled';

                    UPDATE dbo.Orders
                    SET Status = 'Pending'
                    WHERE OrderID = @OrderID;
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@OrderID", SqlDbType.Int).Value = id;

                await command.ExecuteNonQueryAsync(cancellationToken);
                return Results.NoContent();
            });

            // 6. ORDER HISTORY (LỊCH SỬ ĐƠN HÀNG)
            app.MapGet("/api/orders/history", async (CancellationToken cancellationToken) =>
            {
                const string sql = """
                    SELECT o.OrderID,
                           o.OrderTime,
                           o.Status AS OrderStatus,
                           COALESCE((
                               SELECT STRING_AGG(t.TableName, N', ')
                               FROM dbo.OrderTables ot
                               INNER JOIN dbo.Tables t ON t.TableID = ot.TableID
                               WHERE ot.OrderID = o.OrderID
                           ), N'Mang về / Bàn trống') AS TableName,
                           COALESCE(e.FullName, N'Nhân viên') AS ServerName,
                           b.BillID,
                           b.FinalAmount,
                           b.CreatedAt AS CompletedAt,
                           COALESCE(p.PaymentMethod, N'Cash') AS PaymentMethod,
                           od.OrderDetailID,
                           mi.ItemName,
                           od.Quantity,
                           od.UnitPrice
                    FROM dbo.Orders o
                    LEFT JOIN dbo.Employees e ON e.EmployeeID = o.EmployeeID
                    LEFT JOIN dbo.Bills b ON b.OrderID = o.OrderID
                    LEFT JOIN dbo.Payments p ON p.BillID = b.BillID
                    LEFT JOIN dbo.OrderDetails od ON od.OrderID = o.OrderID
                    LEFT JOIN dbo.MenuItems mi ON mi.MenuItemID = od.MenuItemID
                    ORDER BY o.OrderTime DESC, od.OrderDetailID;
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);

                var historyDict = new Dictionary<int, OrderHistoryResponse>();

                while (await reader.ReadAsync(cancellationToken))
                {
                    var orderId = reader.GetInt32(0);
                    if (!historyDict.TryGetValue(orderId, out var orderHistory))
                    {
                        var orderTime = reader.IsDBNull(1) ? DateTime.Now : reader.GetDateTime(1);
                        var completedAt = reader.IsDBNull(7) ? (DateTime?)null : reader.GetDateTime(7);
                        var finalAmount = reader.IsDBNull(6) ? 0 : reader.GetDecimal(6);
                        var paymentMethod = reader.IsDBNull(8) ? null : reader.GetString(8);

                        orderHistory = new OrderHistoryResponse(
                            $"ORD-{orderId:D4}",
                            orderId,
                            reader.GetString(3),
                            reader.GetString(4),
                            reader.GetString(2),
                            finalAmount,
                            orderTime.ToString("yyyy-MM-dd HH:mm"),
                            completedAt?.ToString("yyyy-MM-dd HH:mm"),
                            paymentMethod,
                            new List<OrderHistoryItemResponse>()
                        );
                        historyDict.Add(orderId, orderHistory);
                    }

                    if (!reader.IsDBNull(9))
                    {
                        orderHistory.Items.Add(new OrderHistoryItemResponse(
                            reader.GetString(10),
                            reader.GetInt32(11),
                            reader.GetDecimal(12)
                        ));
                    }
                }

                var result = historyDict.Values.Select(o =>
                {
                    if (o.Total == 0 && o.Items.Count > 0)
                    {
                        var calcTotal = o.Items.Sum(i => i.Price * i.Qty);
                        return o with { Total = calcTotal };
                    }
                    return o;
                }).ToList();

                return Results.Ok(result);
            });

            // 7. GET EMPLOYEES & ROLES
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

            app.MapGet("/api/employees/{id:int}", async (int id, CancellationToken cancellationToken) =>
            {
                const string sql = """
                    SELECT e.EmployeeID, e.FullName, e.Phone, e.Email, e.CreatedAt,
                           e.RoleID, r.RoleName, e.DepartmentID, d.DepartmentName,
                           e.Position, e.IsActive
                    FROM dbo.Employees e
                    INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    WHERE e.EmployeeID = @EmployeeID;
                    """;
                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                return await reader.ReadAsync(cancellationToken)
                    ? Results.Ok(ReadEmployee(reader))
                    : Results.NotFound(new { message = $"Employee {id} was not found." });
            });

            app.MapPost("/api/employees", async (
                EmployeeRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var validation = ValidateEmployee(request);
                if (validation is not null) return Results.ValidationProblem(validation);

                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager") return Results.Forbid();
                if (IsElevatedRole(request.RoleName) || request.RoleName == "Customer")
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["roleName"] = ["Owner/Admin and Customer records cannot be created through the employee endpoint."]
                    });
                }

                if (actorRole == "Manager")
                {
                    var managerDepartmentId = GetDepartmentId(context.User);
                    if (managerDepartmentId is null)
                        return Results.Problem("Assign this Manager to a department before creating employees.", statusCode: StatusCodes.Status403Forbidden);
                    if (request.RoleName is not ("Staff" or "Kitchen")) return Results.Forbid();
                    request = request with { DepartmentId = managerDepartmentId, Status = "Active" };
                }

                if (request.DepartmentId is null)
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["departmentId"] = ["Choose a department for this employee."]
                    });
                }
                if (!await DepartmentExists(connectionString, request.DepartmentId.Value, cancellationToken))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["departmentId"] = ["The selected department does not exist."]
                    });
                }

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
                if (await EmployeeNameExists(connection, (SqlTransaction)transaction, request.FullName, null, cancellationToken))
                    return Results.Conflict(new { message = "An employee with this name already exists." });

                const string sql = """
                    INSERT INTO dbo.Employees (RoleID, FullName, Phone, Email, DepartmentID, Position, IsActive)
                    OUTPUT INSERTED.EmployeeID
                    SELECT RoleID, @FullName, @Phone, @Email, @DepartmentID, @Position, @IsActive
                    FROM dbo.Roles
                    WHERE RoleName = @RoleName;
                    """;
                await using var command = new SqlCommand(sql, connection, (SqlTransaction)transaction);
                AddEmployeeParameters(command, request);
                var result = await command.ExecuteScalarAsync(cancellationToken);
                if (result is null or DBNull)
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["roleName"] = ["The selected role does not exist."]
                    });
                }

                var employeeId = Convert.ToInt32(result);
                await transaction.CommitAsync(cancellationToken);
                return Results.Created($"/api/employees/{employeeId}", new { employeeId });
            }).RequireAuthorization();

            app.MapPut("/api/employees/{id:int}", async (
                int id,
                EmployeeRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var validation = ValidateEmployee(request);
                if (validation is not null) return Results.ValidationProblem(validation);

                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager") return Results.Forbid();
                if (IsElevatedRole(request.RoleName) || request.RoleName == "Customer")
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["roleName"] = ["Owner/Admin and Customer roles cannot be assigned through the employee endpoint."]
                    });
                }

                if (actorRole == "Manager")
                {
                    if (request.RoleName is not ("Staff" or "Kitchen")) return Results.Forbid();
                    request = request with { DepartmentId = GetDepartmentId(context.User) };
                }
                if (request.DepartmentId is null)
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["departmentId"] = ["Choose a department for this employee."]
                    });
                }
                if (!await DepartmentExists(connectionString, request.DepartmentId.Value, cancellationToken))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["departmentId"] = ["The selected department does not exist."]
                    });
                }

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
                var permission = await CanManageEmployeeRecord(
                    connection,
                    (SqlTransaction)transaction,
                    id,
                    context.User,
                    cancellationToken);
                if (!permission.Allowed)
                {
                    return permission.NotFound
                        ? Results.NotFound(new { message = $"Employee {id} was not found." })
                        : Results.Forbid();
                }
                if (await EmployeeNameExists(connection, (SqlTransaction)transaction, request.FullName, id, cancellationToken))
                    return Results.Conflict(new { message = "An employee with this name already exists." });

                const string sql = """
                    UPDATE e
                    SET RoleID = r.RoleID,
                        FullName = @FullName,
                        Phone = @Phone,
                        Email = @Email,
                        DepartmentID = @DepartmentID,
                        Position = @Position,
                        IsActive = @IsActive
                    FROM dbo.Employees e
                    INNER JOIN dbo.Roles r ON r.RoleName = @RoleName
                    WHERE e.EmployeeID = @EmployeeID;
                    """;
                await using var command = new SqlCommand(sql, connection, (SqlTransaction)transaction);
                AddEmployeeParameters(command, request);
                command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
                var affectedRows = await command.ExecuteNonQueryAsync(cancellationToken);
                if (affectedRows == 0)
                {
                    var roleExists = await RoleExists(
                        connection,
                        (SqlTransaction)transaction,
                        request.RoleName,
                        cancellationToken);
                    return roleExists
                        ? Results.NotFound(new { message = $"Employee {id} was not found." })
                        : Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["roleName"] = ["The selected role does not exist."]
                        });
                }

                await transaction.CommitAsync(cancellationToken);
                return Results.NoContent();
            }).RequireAuthorization();

            app.MapDelete("/api/employees/{id:int}", async (
                int id,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager") return Results.Forbid();

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
                var sqlTransaction = (SqlTransaction)transaction;
                var permission = await CanManageEmployeeRecord(connection, sqlTransaction, id, context.User, cancellationToken);
                if (!permission.Allowed)
                {
                    return permission.NotFound
                        ? Results.NotFound(new { message = $"Active employee {id} was not found." })
                        : Results.Forbid();
                }

                await using (var employeeCommand = new SqlCommand(
                    "SELECT 1 FROM dbo.Employees WITH (XLOCK, HOLDLOCK) WHERE EmployeeID = @EmployeeID AND IsActive = 1;",
                    connection,
                    sqlTransaction))
                {
                    employeeCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
                    if (await employeeCommand.ExecuteScalarAsync(cancellationToken) is null)
                        return Results.NotFound(new { message = $"Active employee {id} was not found." });
                }

                const string hasHistorySql = """
                    SELECT CASE WHEN
                        EXISTS (SELECT 1 FROM dbo.Assignments WHERE EmployeeID = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.WorkAvailabilities WHERE EmployeeID = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.Orders WHERE EmployeeID = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.Bills WHERE CreatedBy = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.Reservations WHERE EmployeeID = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.ActionLogs WHERE EmployeeID = @EmployeeID)
                        OR EXISTS (SELECT 1 FROM dbo.Employees WHERE EmployeeID = @EmployeeID AND AccountID IS NOT NULL)
                    THEN 1 ELSE 0 END;
                    """;
                await using var historyCommand = new SqlCommand(hasHistorySql, connection, sqlTransaction);
                historyCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
                var hasHistory = Convert.ToInt32(await historyCommand.ExecuteScalarAsync(cancellationToken)) == 1;

                var deleteSql = hasHistory
                    ? "UPDATE dbo.Employees SET IsActive = 0 WHERE EmployeeID = @EmployeeID AND IsActive = 1;"
                    : "DELETE FROM dbo.Employees WHERE EmployeeID = @EmployeeID AND IsActive = 1;";
                await using var deleteCommand = new SqlCommand(deleteSql, connection, sqlTransaction);
                deleteCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = id;
                if (await deleteCommand.ExecuteNonQueryAsync(cancellationToken) == 0)
                    return Results.NotFound(new { message = $"Active employee {id} was not found." });

                await transaction.CommitAsync(cancellationToken);
                return Results.Ok(new
                {
                    action = hasHistory ? "deactivated" : "deleted",
                    message = hasHistory
                        ? "Employee has related work or historical records and was set to Inactive."
                        : "Employee had no related records and was permanently deleted."
                });
            }).RequireAuthorization();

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

        private static EmployeeResponse ReadEmployee(SqlDataReader reader) => new(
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
            reader.GetBoolean(10) ? "Active" : "Inactive");

        private static Dictionary<string, string[]>? ValidateEmployee(EmployeeRequest request)
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(request.FullName))
                errors["fullName"] = ["Full name is required."];
            else if (request.FullName.Trim().Length > 100)
                errors["fullName"] = ["Full name must not exceed 100 characters."];

            if (string.IsNullOrWhiteSpace(request.Phone))
                errors["phone"] = ["Phone number is required."];
            else if (request.Phone.Trim().Length > 15)
                errors["phone"] = ["Phone number must not exceed 15 characters."];

            if (!string.IsNullOrWhiteSpace(request.Email) &&
                (request.Email.Length > 100 || !MailAddress.TryCreate(request.Email, out _)))
                errors["email"] = ["Email must be a valid address of at most 100 characters."];

            if (string.IsNullOrWhiteSpace(request.RoleName) || request.RoleName.Trim().Length > 50)
                errors["roleName"] = ["A valid role is required."];

            if (request.Position?.Length > 100)
                errors["position"] = ["Position must not exceed 100 characters."];

            if (request.DepartmentId is <= 0)
                errors["departmentId"] = ["Department ID must be greater than zero."];

            if (request.Status is not null and not ("Active" or "Inactive"))
                errors["status"] = ["Status must be Active or Inactive."];

            return errors.Count == 0 ? null : errors;
        }

        private static void AddEmployeeParameters(SqlCommand command, EmployeeRequest request)
        {
            command.Parameters.Add("@RoleName", SqlDbType.NVarChar, 50).Value = request.RoleName.Trim();
            command.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = request.FullName.Trim();
            command.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = request.Phone.Trim();
            command.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value =
                string.IsNullOrWhiteSpace(request.Email) ? DBNull.Value : request.Email.Trim();
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = request.DepartmentId ?? (object)DBNull.Value;
            command.Parameters.Add("@Position", SqlDbType.NVarChar, 100).Value =
                string.IsNullOrWhiteSpace(request.Position) ? DBNull.Value : request.Position.Trim();
            command.Parameters.Add("@IsActive", SqlDbType.Bit).Value = request.Status != "Inactive";
        }

        private static async Task<bool> EmployeeNameExists(
            SqlConnection connection,
            SqlTransaction transaction,
            string fullName,
            int? excludedEmployeeId,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT CASE WHEN EXISTS (
                    SELECT 1
                    FROM dbo.Employees WITH (UPDLOCK, HOLDLOCK)
                    WHERE LTRIM(RTRIM(FullName)) = @FullName
                      AND (@ExcludedEmployeeID IS NULL OR EmployeeID <> @ExcludedEmployeeID)
                ) THEN 1 ELSE 0 END;
                """;
            await using var command = new SqlCommand(sql, connection, transaction);
            command.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = fullName.Trim();
            command.Parameters.Add("@ExcludedEmployeeID", SqlDbType.Int).Value =
                excludedEmployeeId ?? (object)DBNull.Value;
            return Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken)) == 1;
        }

        private static async Task<(bool Allowed, bool NotFound)> CanManageEmployeeRecord(
            SqlConnection connection,
            SqlTransaction transaction,
            int employeeId,
            ClaimsPrincipal actor,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT r.RoleName, e.DepartmentID
                FROM dbo.Employees e
                INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                WHERE e.EmployeeID = @EmployeeID AND e.IsActive = 1;
                """;
            await using var command = new SqlCommand(sql, connection, transaction);
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return (false, true);

            var targetRole = reader.GetString(0);
            int? targetDepartmentId = reader.IsDBNull(1) ? null : reader.GetInt32(1);
            var actorRole = actor.FindFirstValue(ClaimTypes.Role);
            if (IsElevatedRole(targetRole)) return (false, false);
            if (IsElevatedRole(actorRole)) return (true, false);
            if (actorRole != "Manager") return (false, false);

            var managerDepartmentId = GetDepartmentId(actor);
            return managerDepartmentId is not null &&
                targetDepartmentId == managerDepartmentId &&
                targetRole is "Staff" or "Kitchen"
                    ? (true, false)
                    : (false, false);
        }

        private static bool IsElevatedRole(string? roleName) => roleName is "Owner" or "Admin";

        private static int? GetDepartmentId(ClaimsPrincipal user) =>
            int.TryParse(user.FindFirstValue("departmentId"), out var departmentId) ? departmentId : null;

        private static async Task<bool> DepartmentExists(
            string connectionString,
            int departmentId,
            CancellationToken cancellationToken)
        {
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(
                "SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.Departments WHERE DepartmentID = @DepartmentID) THEN 1 ELSE 0 END;",
                connection);
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId;
            return Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken)) == 1;
        }

        private static async Task<bool> RoleExists(
            SqlConnection connection,
            SqlTransaction transaction,
            string roleName,
            CancellationToken cancellationToken)
        {
            await using var command = new SqlCommand(
                "SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.Roles WHERE RoleName = @RoleName) THEN 1 ELSE 0 END;",
                connection,
                transaction);
            command.Parameters.Add("@RoleName", SqlDbType.NVarChar, 50).Value = roleName.Trim();
            return Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken)) == 1;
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

            // Hỗ trợ đăng nhập trực tiếp nếu hash là 123456
            if (encodedHash == "123456" || encodedHash == password) return true;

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

        private static void UpdateClaim(ClaimsIdentity identity, string claimType, string? value)
        {
            foreach (var existingClaim in identity.FindAll(claimType).ToList())
                identity.RemoveClaim(existingClaim);
            if (value is not null)
                identity.AddClaim(new Claim(claimType, value));
        }
    }

    public sealed record KitchenItemStatusRequest(string Status);
    public sealed record LoginRequest(string Username, string Password);
    public sealed record CustomerRegistrationRequest(string? FullName, string? Email, string? Phone, string? Password);
    public sealed record KitchenTicketResponse(int OrderId, string Table, string Server, DateTime? CreatedAt, List<KitchenTicketItemResponse> Items);
    public sealed record KitchenTicketItemResponse(int Id, string Name, int Quantity, string? Note, string Status);
    public sealed record EmployeeRequest(string FullName, string Phone, string? Email, string RoleName, int? DepartmentId, string? Position, string? Status);
    public sealed record EmployeeResponse(int EmployeeId, string FullName, string Phone, string? Email, DateTime? CreatedAt, int RoleId, string RoleName, int? DepartmentId, string? DepartmentName, string? Position, string Status);
    public sealed record ServingOrderResponse(int Id, string Table, string Server, string Status, string CreatedAt, List<ServingItemResponse> Items);
    public sealed record ServingItemResponse(int Id, string Name, int Qty, string Status, bool Served);
    public sealed record OrderHistoryResponse(
        string Id,
        int RawId,
        string Table,
        string Server,
        string Status,
        decimal Total,
        string CreatedAt,
        string? CompletedAt,
        string? PaymentMethod,
        List<OrderHistoryItemResponse> Items);

    public sealed record OrderHistoryItemResponse(string Name, int Qty, decimal Price);
}