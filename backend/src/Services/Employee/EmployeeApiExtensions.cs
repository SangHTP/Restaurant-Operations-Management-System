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
            ShiftManagementApi.Map(app, connectionString);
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
                        OR EXISTS (SELECT 1 FROM dbo.Accounts WHERE EmployeeID = @EmployeeID)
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
    public sealed record EmployeeRequest(string FullName, string Phone, string? Email, string RoleName, int? DepartmentId, string? Position, string? Status);
    public sealed record EmployeeResponse(int EmployeeId, string FullName, string Phone, string? Email, DateTime? CreatedAt, int RoleId, string RoleName, int? DepartmentId, string? DepartmentName, string? Position, string Status);
}