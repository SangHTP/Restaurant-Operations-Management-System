using Microsoft.Data.SqlClient;
using System.Data;
using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;

namespace backend.src.Services.Employee
{
    public static class AccountManagementApi
    {
        public static void Map(WebApplication app, string connectionString)
        {
            // 1. LẤY DANH SÁCH TÀI KHOẢN (GET /api/accounts)
            app.MapGet("/api/accounts", async (HttpContext context, CancellationToken cancellationToken) =>
            {
                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager")
                    return Results.Forbid();

                int? managerDepartmentId = null;
                if (actorRole == "Manager")
                {
                    managerDepartmentId = GetDepartmentId(context.User);
                    if (managerDepartmentId is null)
                        return Results.Ok(Array.Empty<AccountListItemResponse>());
                }

                const string sql = """
                    SELECT a.AccountID,
                           a.AccountType,
                           a.Username,
                           COALESCE(e.FullName, c.FullName, a.Username) AS FullName,
                           COALESCE(e.Email, c.Email) AS Email,
                           COALESCE(e.Phone, c.Phone, '') AS Phone,
                           e.DepartmentID,
                           d.DepartmentName,
                           CASE
                               WHEN a.AccountType = 'Customer' THEN N'Customer'
                               ELSE COALESCE(r.RoleName, N'Staff')
                           END AS RoleName,
                           CASE
                               WHEN a.IsActive = 1 AND (a.AccountType = 'Customer' OR COALESCE(e.IsActive, 1) = 1)
                                   THEN 'Active'
                               ELSE 'Inactive'
                           END AS Status,
                           a.CreatedAt
                    FROM dbo.Accounts a
                    LEFT JOIN dbo.Employees e ON e.AccountID = a.AccountID
                    LEFT JOIN dbo.Roles r ON r.RoleID = e.RoleID
                    LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                    LEFT JOIN dbo.Customers c ON c.AccountID = a.AccountID
                    WHERE (@IsManager = 0 OR (
                        a.AccountType = 'Employee'
                        AND e.DepartmentID = @ManagerDepartmentId
                        AND r.RoleName IN (N'Staff', N'Kitchen')
                    ))
                    ORDER BY a.CreatedAt DESC, a.AccountID DESC;
                    """;

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var command = new SqlCommand(sql, connection);
                command.Parameters.Add("@IsManager", SqlDbType.Bit).Value = actorRole == "Manager";
                command.Parameters.Add("@ManagerDepartmentId", SqlDbType.Int).Value =
                    managerDepartmentId ?? (object)DBNull.Value;

                var accounts = new List<AccountListItemResponse>();
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                while (await reader.ReadAsync(cancellationToken))
                {
                    accounts.Add(new AccountListItemResponse(
                        reader.GetInt32(0),
                        reader.GetString(1),
                        reader.GetString(2),
                        reader.GetString(3),
                        reader.IsDBNull(4) ? null : reader.GetString(4),
                        reader.GetString(5),
                        reader.IsDBNull(6) ? null : reader.GetInt32(6),
                        reader.IsDBNull(7) ? null : reader.GetString(7),
                        reader.GetString(8),
                        reader.GetString(9),
                        reader.IsDBNull(10) ? null : reader.GetDateTime(10)));
                }

                return Results.Ok(accounts);
            }).RequireAuthorization();

            // 2. TẠO TÀI KHOẢN MỚI (POST /api/accounts)
            app.MapPost("/api/accounts", async (
                CreateAccountRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager")
                    return Results.Forbid();

                var validation = ValidateCreateRequest(request);
                if (validation is not null)
                    return Results.ValidationProblem(validation);

                var roleName = request.RoleName.Trim();
                if (IsElevatedRole(roleName))
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["roleName"] = ["Owner/Admin accounts cannot be created here."]
                    });
                }

                var isCustomer = string.Equals(roleName, "Customer", StringComparison.OrdinalIgnoreCase);
                var accountType = isCustomer ? "Customer" : "Employee";
                var departmentId = request.DepartmentId;

                if (actorRole == "Manager")
                {
                    var managerDepartmentId = GetDepartmentId(context.User);
                    if (managerDepartmentId is null)
                        return Results.Problem("Assign this Manager to a department first.", statusCode: StatusCodes.Status403Forbidden);
                    if (roleName is not ("Staff" or "Kitchen"))
                        return Results.Forbid();

                    departmentId = managerDepartmentId;
                }

                if (!isCustomer)
                {
                    if (departmentId is null or <= 0)
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["departmentId"] = ["Choose a department for this employee."]
                        });
                    }

                    if (!await DepartmentExists(connectionString, departmentId.Value, cancellationToken))
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["departmentId"] = ["The selected department does not exist."]
                        });
                    }
                }

                var rawPassword = string.IsNullOrWhiteSpace(request.Password)
                    ? GenerateTemporaryPassword()
                    : request.Password;
                var passwordHash = EmployeeApiExtensions.HashPassword(rawPassword);

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

                const string insertAccountSql = """
                    INSERT INTO dbo.Accounts (Username, PasswordHash, AccountType, IsActive)
                    OUTPUT INSERTED.AccountID
                    VALUES (@Username, @PasswordHash, @AccountType, 1);
                    """;

                int accountId;
                await using (var accCmd = new SqlCommand(insertAccountSql, connection, transaction))
                {
                    accCmd.Parameters.Add("@Username", SqlDbType.VarChar, 50).Value = request.Username.Trim();
                    accCmd.Parameters.Add("@PasswordHash", SqlDbType.VarChar, 255).Value = passwordHash;
                    accCmd.Parameters.Add("@AccountType", SqlDbType.VarChar, 20).Value = accountType;
                    accountId = Convert.ToInt32(await accCmd.ExecuteScalarAsync(cancellationToken));
                }

                if (isCustomer)
                {
                    const string insertCustomerSql = """
                        INSERT INTO dbo.Customers (AccountID, FullName, Phone, Email)
                        VALUES (@AccountID, @FullName, @Phone, @Email);
                        """;
                    await using var custCmd = new SqlCommand(insertCustomerSql, connection, transaction);
                    custCmd.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    custCmd.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = request.FullName.Trim();
                    custCmd.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = request.Phone.Trim();
                    custCmd.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value =
                        string.IsNullOrWhiteSpace(request.Email) ? DBNull.Value : request.Email.Trim();
                    await custCmd.ExecuteNonQueryAsync(cancellationToken);
                }
                else
                {
                    const string insertEmployeeSql = """
                        INSERT INTO dbo.Employees (AccountID, RoleID, DepartmentID, FullName, Phone, Email, IsActive)
                        SELECT @AccountID, r.RoleID, @DepartmentID, @FullName, @Phone, @Email, 1
                        FROM dbo.Roles r
                        WHERE r.RoleName = @RoleName;
                        """;
                    await using var empCmd = new SqlCommand(insertEmployeeSql, connection, transaction);
                    empCmd.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    empCmd.Parameters.Add("@RoleName", SqlDbType.NVarChar, 50).Value = roleName;
                    empCmd.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId!.Value;
                    empCmd.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = request.FullName.Trim();
                    empCmd.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = request.Phone.Trim();
                    empCmd.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value =
                        string.IsNullOrWhiteSpace(request.Email) ? DBNull.Value : request.Email.Trim();

                    if (await empCmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["roleName"] = ["The selected role does not exist."]
                        });
                    }
                }

                await transaction.CommitAsync(cancellationToken);
                return Results.Created($"/api/accounts/{accountId}", new { accountId, accountType });
            }).RequireAuthorization();

            // 3. CẬP NHẬT TÀI KHOẢN (PUT /api/accounts/{accountType}/{accountId})
            app.MapPut("/api/accounts/{accountType}/{accountId:int}", async (
                string accountType,
                int accountId,
                UpdateAccountRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager")
                    return Results.Forbid();

                var validation = ValidateUpdateRequest(request);
                if (validation is not null)
                    return Results.ValidationProblem(validation);

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

                var target = await GetTargetAccountAsync(connection, transaction, accountId, cancellationToken);
                if (target is null)
                    return Results.NotFound(new { message = $"Account {accountId} was not found." });

                if (!CanManageTargetAccount(actorRole, GetDepartmentId(context.User), target))
                    return Results.Forbid();

                var isCustomer = string.Equals(target.AccountType, "Customer", StringComparison.OrdinalIgnoreCase);
                var newRoleName = isCustomer ? "Customer" : request.RoleName.Trim();

                if (!isCustomer)
                {
                    if (IsElevatedRole(newRoleName) || newRoleName == "Customer")
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["roleName"] = ["Invalid role assignment for employee account."]
                        });
                    }

                    if (actorRole == "Manager" && newRoleName is not ("Staff" or "Kitchen"))
                        return Results.Forbid();
                }

                var departmentId = actorRole == "Manager"
                    ? GetDepartmentId(context.User)
                    : request.DepartmentId;

                if (!isCustomer)
                {
                    if (departmentId is null or <= 0)
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["departmentId"] = ["Choose a department for this employee."]
                        });
                    }

                    if (!await DepartmentExists(connectionString, departmentId.Value, cancellationToken))
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["departmentId"] = ["The selected department does not exist."]
                        });
                    }
                }

                const string updateAccountSql = """
                    UPDATE dbo.Accounts
                    SET Username = @Username
                    WHERE AccountID = @AccountID;
                    """;
                await using (var accCmd = new SqlCommand(updateAccountSql, connection, transaction))
                {
                    accCmd.Parameters.Add("@Username", SqlDbType.VarChar, 50).Value = request.Username.Trim();
                    accCmd.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    await accCmd.ExecuteNonQueryAsync(cancellationToken);
                }

                if (isCustomer)
                {
                    const string upsertCustomerSql = """
                        IF EXISTS (SELECT 1 FROM dbo.Customers WHERE AccountID = @AccountID)
                            UPDATE dbo.Customers
                            SET FullName = @FullName, Phone = @Phone, Email = @Email
                            WHERE AccountID = @AccountID;
                        ELSE
                            INSERT INTO dbo.Customers (AccountID, FullName, Phone, Email)
                            VALUES (@AccountID, @FullName, @Phone, @Email);
                        """;
                    await using var custCmd = new SqlCommand(upsertCustomerSql, connection, transaction);
                    custCmd.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    custCmd.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = request.FullName.Trim();
                    custCmd.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = request.Phone.Trim();
                    custCmd.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value =
                        string.IsNullOrWhiteSpace(request.Email) ? DBNull.Value : request.Email.Trim();
                    await custCmd.ExecuteNonQueryAsync(cancellationToken);
                }
                else
                {
                    const string updateEmployeeSql = """
                        UPDATE e
                        SET RoleID = r.RoleID,
                            DepartmentID = @DepartmentID,
                            FullName = @FullName,
                            Phone = @Phone,
                            Email = @Email
                        FROM dbo.Employees e
                        INNER JOIN dbo.Roles r ON r.RoleName = @RoleName
                        WHERE e.AccountID = @AccountID;
                        """;
                    await using var empCmd = new SqlCommand(updateEmployeeSql, connection, transaction);
                    empCmd.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                    empCmd.Parameters.Add("@RoleName", SqlDbType.NVarChar, 50).Value = newRoleName;
                    empCmd.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId!.Value;
                    empCmd.Parameters.Add("@FullName", SqlDbType.NVarChar, 100).Value = request.FullName.Trim();
                    empCmd.Parameters.Add("@Phone", SqlDbType.VarChar, 15).Value = request.Phone.Trim();
                    empCmd.Parameters.Add("@Email", SqlDbType.VarChar, 100).Value =
                        string.IsNullOrWhiteSpace(request.Email) ? DBNull.Value : request.Email.Trim();

                    if (await empCmd.ExecuteNonQueryAsync(cancellationToken) == 0)
                    {
                        return Results.ValidationProblem(new Dictionary<string, string[]>
                        {
                            ["roleName"] = ["Employee record or selected role was not found."]
                        });
                    }
                }

                await transaction.CommitAsync(cancellationToken);
                return Results.NoContent();
            }).RequireAuthorization();

            // 4. BẬT / TẮT TRẠNG THÁI TÀI KHOẢN (PATCH /api/accounts/{accountType}/{accountId}/status)
            app.MapPatch("/api/accounts/{accountType}/{accountId:int}/status", async (
                string accountType,
                int accountId,
                AccountStatusRequest request,
                HttpContext context,
                CancellationToken cancellationToken) =>
            {
                var actorRole = context.User.FindFirstValue(ClaimTypes.Role);
                if (!IsElevatedRole(actorRole) && actorRole != "Manager")
                    return Results.Forbid();

                await using var connection = new SqlConnection(connectionString);
                await connection.OpenAsync(cancellationToken);
                await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

                var target = await GetTargetAccountAsync(connection, transaction, accountId, cancellationToken);
                if (target is null)
                    return Results.NotFound(new { message = $"Account {accountId} was not found." });

                if (!CanManageTargetAccount(actorRole, GetDepartmentId(context.User), target))
                    return Results.Forbid();

                const string sql = """
                    UPDATE dbo.Accounts
                    SET IsActive = @IsActive
                    WHERE AccountID = @AccountID;

                    UPDATE dbo.Employees
                    SET IsActive = @IsActive
                    WHERE AccountID = @AccountID;
                    """;

                await using var command = new SqlCommand(sql, connection, transaction);
                command.Parameters.Add("@IsActive", SqlDbType.Bit).Value = request.IsActive;
                command.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
                await command.ExecuteNonQueryAsync(cancellationToken);

                await transaction.CommitAsync(cancellationToken);
                return Results.NoContent();
            }).RequireAuthorization();
        }

        private static bool IsElevatedRole(string? roleName) => roleName is "Owner" or "Admin";

        private static int? GetDepartmentId(ClaimsPrincipal user) =>
            int.TryParse(user.FindFirstValue("departmentId"), out var id) ? id : null;

        private static bool CanManageTargetAccount(string? actorRole, int? managerDepartmentId, TargetAccountInfo target)
        {
            if (IsElevatedRole(target.RoleName)) return false;
            if (IsElevatedRole(actorRole)) return true;
            if (actorRole != "Manager") return false;

            return string.Equals(target.AccountType, "Employee", StringComparison.OrdinalIgnoreCase)
                && managerDepartmentId is not null
                && target.DepartmentId == managerDepartmentId
                && target.RoleName is "Staff" or "Kitchen";
        }

        private static async Task<TargetAccountInfo?> GetTargetAccountAsync(
            SqlConnection connection,
            SqlTransaction transaction,
            int accountId,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT a.AccountID,
                       a.AccountType,
                       CASE WHEN a.AccountType = 'Customer' THEN N'Customer' ELSE COALESCE(r.RoleName, N'Staff') END,
                       e.DepartmentID
                FROM dbo.Accounts a
                LEFT JOIN dbo.Employees e ON e.AccountID = a.AccountID
                LEFT JOIN dbo.Roles r ON r.RoleID = e.RoleID
                WHERE a.AccountID = @AccountID;
                """;
            await using var command = new SqlCommand(sql, connection, transaction);
            command.Parameters.Add("@AccountID", SqlDbType.Int).Value = accountId;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return null;

            return new TargetAccountInfo(
                reader.GetInt32(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetInt32(3));
        }

        private static async Task<bool> DepartmentExists(string connectionString, int departmentId, CancellationToken cancellationToken)
        {
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(
                "SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.Departments WHERE DepartmentID = @DepartmentID) THEN 1 ELSE 0 END;",
                connection);
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId;
            return Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken)) == 1;
        }

        private static Dictionary<string, string[]>? ValidateCreateRequest(CreateAccountRequest request)
        {
            var errors = ValidateCommonFields(request.Username, request.FullName, request.Email, request.Phone, request.RoleName);
            if (string.Equals(request.RoleName?.Trim(), "Customer", StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrWhiteSpace(request.Password) || request.Password.Length < 8))
            {
                errors["password"] = ["Customer password must be at least 8 characters."];
            }
            return errors.Count == 0 ? null : errors;
        }

        private static Dictionary<string, string[]>? ValidateUpdateRequest(UpdateAccountRequest request)
        {
            var errors = ValidateCommonFields(request.Username, request.FullName, request.Email, request.Phone, request.RoleName);
            return errors.Count == 0 ? null : errors;
        }

        private static Dictionary<string, string[]> ValidateCommonFields(
            string username,
            string fullName,
            string? email,
            string phone,
            string roleName)
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(username) || username.Trim().Length > 50)
                errors["username"] = ["Username is required and must not exceed 50 characters."];
            if (string.IsNullOrWhiteSpace(fullName) || fullName.Trim().Length > 100)
                errors["fullName"] = ["Full name is required and must not exceed 100 characters."];
            if (string.IsNullOrWhiteSpace(phone) || phone.Trim().Length > 15)
                errors["phone"] = ["Phone number is required and must not exceed 15 characters."];
            if (!string.IsNullOrWhiteSpace(email) && (email.Trim().Length > 100 || !MailAddress.TryCreate(email.Trim(), out _)))
                errors["email"] = ["Email must be a valid address of at most 100 characters."];
            if (string.IsNullOrWhiteSpace(roleName) || roleName.Trim().Length > 50)
                errors["roleName"] = ["Role is required."];
            return errors;
        }

        private static string GenerateTemporaryPassword() =>
            $"Lumiere@{Convert.ToHexString(RandomNumberGenerator.GetBytes(4))}";

        private sealed record TargetAccountInfo(int AccountId, string AccountType, string RoleName, int? DepartmentId);

        public sealed record AccountListItemResponse(
            int AccountId,
            string AccountType,
            string Username,
            string FullName,
            string? Email,
            string Phone,
            int? DepartmentId,
            string? DepartmentName,
            string RoleName,
            string Status,
            DateTime? CreatedAt);

        public sealed record CreateAccountRequest(
            string AccountType,
            string Username,
            string? Password,
            string FullName,
            string? Email,
            string Phone,
            string RoleName,
            int? DepartmentId);

        public sealed record UpdateAccountRequest(
            string Username,
            string FullName,
            string? Email,
            string Phone,
            string RoleName,
            int? DepartmentId);

        public sealed record AccountStatusRequest(bool IsActive);
    }
}