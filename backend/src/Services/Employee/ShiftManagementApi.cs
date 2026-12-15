using System.Data;
using System.Security.Claims;
using Microsoft.Data.SqlClient;

namespace backend.src.Services.Employee;

public static class ShiftManagementApi
{
    public static void Map(WebApplication app, string connectionString)
    {
        var routes = app.MapGroup("/api").RequireAuthorization();

        // 1. LẤY DANH SÁCH CA LÀM
        routes.MapGet("/shifts", async (HttpContext context, CancellationToken cancellationToken) =>
        {
            if (!CanUseShiftManagement(context.User)) return Results.Forbid();
            const string sql = """
                SELECT ShiftID, ShiftName, StartTime, EndTime, RequiredStaff, Status, RegistrationOpen
                FROM dbo.Shifts
                WHERE Status <> N'Cancelled'
                  AND (@CanManage = 1 OR (Status = N'Open' AND RegistrationOpen = 1))
                ORDER BY StartTime, ShiftName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@CanManage", SqlDbType.Bit).Value = CanManage(context.User);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var shifts = new List<ShiftResponse>();
            while (await reader.ReadAsync(cancellationToken))
            {
                shifts.Add(ReadShift(reader));
            }
            return Results.Ok(shifts);
        });

        // 2. TẠO CA LÀM MỚI
        routes.MapPost("/shifts", async (
            ShiftRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            var validation = ValidateShift(request);
            if (validation is not null) return Results.ValidationProblem(validation);

            const string sql = """
                INSERT INTO dbo.Shifts (ShiftName, StartTime, EndTime, RequiredStaff, RegistrationOpen, Status)
                OUTPUT INSERTED.ShiftID
                VALUES (@ShiftName, @StartTime, @EndTime, @RequiredStaff, @RegistrationOpen, N'Open');
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            AddShiftParameters(command, request);
            var id = Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken));
            return Results.Created($"/api/shifts/{id}", new { shiftId = id });
        });

        // 3. CẬP NHẬT CA LÀM
        routes.MapPut("/shifts/{id:int}", async (
            int id,
            ShiftRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            var validation = ValidateShift(request);
            if (validation is not null) return Results.ValidationProblem(validation);

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;

            const string sql = """
                UPDATE dbo.Shifts
                SET ShiftName = @ShiftName,
                    StartTime = @StartTime,
                    EndTime = @EndTime,
                    RequiredStaff = @RequiredStaff,
                    RegistrationOpen = @RegistrationOpen
                WHERE ShiftID = @ShiftID AND Status <> N'Cancelled';
                """;
            await using var command = new SqlCommand(sql, connection, sqlTransaction);
            AddShiftParameters(command, request);
            command.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            var affected = await command.ExecuteNonQueryAsync(cancellationToken);
            if (affected == 0)
                return Results.NotFound(new { message = $"Shift {id} was not found." });

            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        });

        // 4. XÓA CA LÀM
        routes.MapDelete("/shifts/{id:int}", async (
            int id,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;

            const string checkSql = """
                SELECT CASE WHEN
                    EXISTS (SELECT 1 FROM dbo.Assignments WHERE ShiftID = @ShiftID)
                    OR EXISTS (SELECT 1 FROM dbo.WorkAvailabilities WHERE ShiftID = @ShiftID)
                THEN 1 ELSE 0 END;
                """;
            await using var command = new SqlCommand(checkSql, connection, sqlTransaction);
            command.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            var hasHistory = Convert.ToInt32(await command.ExecuteScalarAsync(cancellationToken)) == 1;

            var deleteSql = hasHistory
                ? "UPDATE dbo.Shifts SET Status = N'Cancelled', RegistrationOpen = 0 WHERE ShiftID = @ShiftID;"
                : "DELETE FROM dbo.Shifts WHERE ShiftID = @ShiftID;";
            await using var deleteCommand = new SqlCommand(deleteSql, connection, sqlTransaction);
            deleteCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            await deleteCommand.ExecuteNonQueryAsync(cancellationToken);

            if (hasHistory)
            {
                await using var cancelAssignments = new SqlCommand(
                    "UPDATE dbo.Assignments SET Status = N'Cancelled' WHERE ShiftID = @ShiftID AND Status <> N'Cancelled';",
                    connection, sqlTransaction);
                cancelAssignments.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
                await cancelAssignments.ExecuteNonQueryAsync(cancellationToken);

                await using var cancelRegistrations = new SqlCommand(
                    "UPDATE dbo.WorkAvailabilities SET Status = N'Cancelled' WHERE ShiftID = @ShiftID AND Status IN (N'Pending', N'Approved');",
                    connection, sqlTransaction);
                cancelRegistrations.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
                await cancelRegistrations.ExecuteNonQueryAsync(cancellationToken);
            }

            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { action = hasHistory ? "cancelled" : "deleted" });
        });

        // 5. LẤY DANH SÁCH NHÂN VIÊN ĐỂ XẾP CA (BỎ LỌC DEPARTMENTID CỦA MANAGER)
        routes.MapGet("/shift-employees", async (HttpContext context, CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();

            const string sql = """
                SELECT e.EmployeeID, e.FullName, r.RoleName, e.DepartmentID, d.DepartmentName
                FROM dbo.Employees e
                INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                LEFT JOIN dbo.Departments d ON d.DepartmentID = e.DepartmentID
                WHERE e.IsActive = 1
                  AND r.RoleName IN (N'Staff', N'Kitchen')
                ORDER BY r.RoleName, e.FullName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var employees = new List<object>();
            while (await reader.ReadAsync(cancellationToken))
            {
                employees.Add(new
                {
                    employeeId = reader.GetInt32(0),
                    fullName = reader.GetString(1),
                    roleName = reader.GetString(2),
                    departmentId = reader.IsDBNull(3) ? (int?)null : reader.GetInt32(3),
                    departmentName = reader.IsDBNull(4) ? "" : reader.GetString(4)
                });
            }
            return Results.Ok(employees);
        });

        // 6. LẤY DANH SÁCH KHU VỰC ĐỂ PHÂN CÔNG BÀN
        routes.MapGet("/shift-areas", async (CancellationToken cancellationToken) =>
        {
            const string sql = "SELECT AreaID, AreaName FROM dbo.Areas WHERE IsDeleted = 0 ORDER BY AreaName;";
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var areas = new List<object>();
            while (await reader.ReadAsync(cancellationToken))
            {
                areas.Add(new
                {
                    areaId = reader.GetInt32(0),
                    areaName = reader.GetString(1)
                });
            }
            return Results.Ok(areas);
        });

        // 7. LẤY LỊCH XẾP CA TRONG TUẦN (TRẢ VỀ CẢ AREA VÀ ROLENAME)
        routes.MapGet("/shift-schedules", async (
            DateOnly weekStart,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });
            if (!CanUseShiftManagement(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (!CanManage(context.User) && employeeId is null) return Results.Unauthorized();

            const string sql = """
                SELECT a.AssignmentID, a.ShiftID, s.ShiftName, a.ShiftDate,
                       s.StartTime, s.EndTime, s.RequiredStaff, a.EmployeeID, e.FullName,
                       a.Status, a.AssignedBy, a.AssignedAt, a.AreaID, ar.AreaName, r.RoleName
                FROM dbo.Assignments a
                INNER JOIN dbo.Shifts s ON s.ShiftID = a.ShiftID
                INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                LEFT JOIN dbo.Areas ar ON ar.AreaID = a.AreaID
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND a.Status <> N'Cancelled'
                  AND (@CanManage = 1 OR a.Status = N'Published')
                ORDER BY a.ShiftDate, s.StartTime, e.FullName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@CanManage", SqlDbType.Bit).Value = CanManage(context.User);
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId ?? (object)DBNull.Value;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            var assignments = new List<ScheduleAssignmentResponse>();
            while (await reader.ReadAsync(cancellationToken))
            {
                assignments.Add(new ScheduleAssignmentResponse(
                    reader.GetInt32(0),
                    reader.GetInt32(1),
                    reader.GetString(2),
                    DateOnly.FromDateTime(reader.GetDateTime(3)),
                    reader.GetTimeSpan(4),
                    reader.GetTimeSpan(5),
                    reader.GetInt32(6),
                    reader.GetInt32(7),
                    reader.GetString(8),
                    reader.GetString(9),
                    reader.IsDBNull(10) ? null : reader.GetInt32(10),
                    reader.GetDateTime(11),
                    reader.IsDBNull(12) ? null : reader.GetInt32(12),
                    reader.IsDBNull(13) ? null : reader.GetString(13),
                    reader.GetString(14)));
            }
            return Results.Ok(assignments);
        });

        // 8. LƯU LỊCH TUẦN DẠNG NHÁP (DRAFT) - HỖ TRỢ GÁN AREA & KHÔNG CHẶN TRÙNG GIỜ
        routes.MapPut("/shift-schedules/{weekStart}", async (
            DateOnly weekStart,
            SaveScheduleRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });
            var managerId = GetEmployeeId(context.User);
            if (managerId is null) return Results.Problem("Missing manager employee ID.", statusCode: StatusCodes.Status403Forbidden);
            if (request.Assignments is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["assignments"] = ["Assignments are required."] });

            var requested = request.Assignments;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;

            // Xóa lịch tuần cũ của tuần này để lưu lại
            const string deleteSql = """
                DELETE a
                FROM dbo.Assignments a
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart);
                """;
            await using (var deleteCommand = new SqlCommand(deleteSql, connection, sqlTransaction))
            {
                deleteCommand.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
                await deleteCommand.ExecuteNonQueryAsync(cancellationToken);
            }

            int count = 0;
            foreach (var item in requested)
            {
                var assignedItems = item.AssignedStaff ??
                    (item.EmployeeIds ?? Array.Empty<int>()).Select(id => new ShiftAssignmentInput(id, null)).ToArray();

                foreach (var staff in assignedItems)
                {
                    await using var insertCommand = new SqlCommand(
                        """
                        INSERT INTO dbo.Assignments (EmployeeID, ShiftID, ShiftDate, AreaID, AssignedBy, AssignedAt, Status)
                        VALUES (@EmployeeID, @ShiftID, @ShiftDate, @AreaID, @AssignedBy, SYSUTCDATETIME(), N'Draft');
                        """,
                        connection,
                        sqlTransaction);
                    insertCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = staff.EmployeeId;
                    insertCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = item.ShiftId;
                    insertCommand.Parameters.Add("@ShiftDate", SqlDbType.Date).Value = item.WorkDate.ToDateTime(TimeOnly.MinValue);
                    insertCommand.Parameters.Add("@AreaID", SqlDbType.Int).Value = staff.AreaId ?? (object)DBNull.Value;
                    insertCommand.Parameters.Add("@AssignedBy", SqlDbType.Int).Value = managerId.Value;
                    await insertCommand.ExecuteNonQueryAsync(cancellationToken);
                    count++;
                }
            }

            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { status = "Draft", assignments = count });
        });

        // 9. XUẤT BẢN LỊCH TUẦN (PUBLISH) - KHÔNG CHẶN TRÙNG GIỜ
        routes.MapPost("/shift-schedules/{weekStart}/publish", async (
            DateOnly weekStart,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);

            const string publishSql = """
                UPDATE dbo.Assignments
                SET Status = N'Published'
                WHERE ShiftDate >= @WeekStart AND ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND Status = N'Draft';
                """;
            await using var publishCommand = new SqlCommand(publishSql, connection);
            publishCommand.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
            var count = await publishCommand.ExecuteNonQueryAsync(cancellationToken);

            return Results.Ok(new { status = "Published", assignments = count });
        });

        // 10. LẤY DANH SÁCH ĐĂNG KÝ CA LÀM (TRẢ VỀ ROLENAME ĐỂ CHIA TAB STAFF / KITCHEN)
        routes.MapGet("/shift-registrations", async (
            DateOnly from,
            DateOnly to,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanUseShiftManagement(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (!CanManage(context.User) && employeeId is null) return Results.Unauthorized();

            const string sql = """
                SELECT w.AvailabilityID, w.ShiftID, s.ShiftName, w.EmployeeID, e.FullName,
                       w.AvailableDate, s.StartTime, s.EndTime, w.Status, w.Note, w.RegisteredAt,
                       r.RoleName
                FROM dbo.WorkAvailabilities w
                INNER JOIN dbo.Shifts s ON s.ShiftID = w.ShiftID
                INNER JOIN dbo.Employees e ON e.EmployeeID = w.EmployeeID
                INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                WHERE w.AvailableDate >= @From AND w.AvailableDate < DATEADD(day, 1, @To)
                  AND (@CanManage = 1 OR w.EmployeeID = @EmployeeID)
                ORDER BY w.AvailableDate, s.StartTime, e.FullName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@From", SqlDbType.Date).Value = from.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@To", SqlDbType.Date).Value = to.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@CanManage", SqlDbType.Bit).Value = CanManage(context.User);
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId ?? (object)DBNull.Value;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            var registrations = new List<ShiftRegistrationResponse>();
            while (await reader.ReadAsync(cancellationToken))
            {
                registrations.Add(new ShiftRegistrationResponse(
                    reader.GetInt32(0),
                    reader.GetInt32(1),
                    reader.GetString(2),
                    reader.GetInt32(3),
                    reader.GetString(4),
                    DateOnly.FromDateTime(reader.GetDateTime(5)),
                    reader.GetTimeSpan(6),
                    reader.GetTimeSpan(7),
                    reader.IsDBNull(8) ? "Pending" : reader.GetString(8),
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.GetDateTime(10),
                    reader.GetString(11)));
            }
            return Results.Ok(registrations);
        });

        // 11. ĐĂNG KÝ CA LÀM (STAFF / KITCHEN) - KHÓA NGÀY QUÁ KHỨ & CHO PHÉP TRÙNG GIỜ
        routes.MapPost("/shift-registrations", async (
            RegisterShiftRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanRegister(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (employeeId is null) return Results.Unauthorized();
            if (request.WorkDate < DateOnly.FromDateTime(DateTime.Today))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["workDate"] = ["Cannot register for a past date."] });

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);

            const string registrationSql = """
                UPDATE TOP (1) dbo.WorkAvailabilities
                SET Status = N'Pending', Note = @Note, RegisteredAt = SYSUTCDATETIME()
                WHERE EmployeeID = @EmployeeID AND ShiftID = @ShiftID AND AvailableDate = @WorkDate
                  AND (Status IN (N'Cancelled', N'Rejected') OR Status IS NULL);

                IF @@ROWCOUNT = 0
                BEGIN
                    INSERT INTO dbo.WorkAvailabilities (EmployeeID, ShiftID, AvailableDate, Status, Note, RegisteredAt)
                    VALUES (@EmployeeID, @ShiftID, @WorkDate, N'Pending', @Note, SYSUTCDATETIME());
                END;
                """;
            await using var registrationCommand = new SqlCommand(registrationSql, connection);
            registrationCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
            registrationCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = request.ShiftId;
            registrationCommand.Parameters.Add("@WorkDate", SqlDbType.Date).Value = request.WorkDate.ToDateTime(TimeOnly.MinValue);
            registrationCommand.Parameters.Add("@Note", SqlDbType.NVarChar, 500).Value = request.Note ?? (object)DBNull.Value;
            await registrationCommand.ExecuteNonQueryAsync(cancellationToken);

            return Results.Ok(new { status = "Pending" });
        });

        routes.MapPut("/shift-registrations/{id:int}", async (
            int id,
            UpdateRegistrationRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanRegister(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (employeeId is null) return Results.Unauthorized();
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(
                """
                UPDATE dbo.WorkAvailabilities
                SET Note = @Note
                WHERE AvailabilityID = @RegistrationID AND EmployeeID = @EmployeeID AND Status = N'Pending';
                """, connection);
            command.Parameters.Add("@Note", SqlDbType.NVarChar, 500).Value = request.Note ?? (object)DBNull.Value;
            command.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
            return await command.ExecuteNonQueryAsync(cancellationToken) == 0
                ? Results.Conflict(new { message = "Only pending requests can be edited." })
                : Results.NoContent();
        });

        routes.MapDelete("/shift-registrations/{id:int}", async (
            int id,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanRegister(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (employeeId is null) return Results.Unauthorized();
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(
                """
                UPDATE dbo.WorkAvailabilities
                SET Status = N'Cancelled'
                WHERE AvailabilityID = @RegistrationID AND EmployeeID = @EmployeeID AND Status IN (N'Pending', N'Approved');
                """, connection);
            command.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
            return await command.ExecuteNonQueryAsync(cancellationToken) == 0
                ? Results.Conflict(new { message = "Only pending or approved requests can be cancelled." })
                : Results.NoContent();
        });

        // 12. DUYỆT ĐƠN (APPROVE / REJECT) - CHECK SỨC CHỨA VÀ TỰ ĐẨY LÊN LỊCH TUẦN (DRAFT)
        routes.MapPatch("/shift-registrations/{id:int}/review", async (
            int id,
            ReviewRegistrationRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (request.Status is not ("Approved" or "Rejected"))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Status must be Approved or Rejected."] });

            var managerId = GetEmployeeId(context.User) ?? 1;

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;

            // Lấy thông tin đơn đăng ký
            const string getRegSql = """
                SELECT w.EmployeeID, w.ShiftID, w.AvailableDate, s.RequiredStaff,
                       (SELECT COUNT(*) FROM dbo.Assignments WHERE ShiftID = w.ShiftID AND ShiftDate = w.AvailableDate AND Status <> N'Cancelled') AS CurrentCount
                FROM dbo.WorkAvailabilities w
                INNER JOIN dbo.Shifts s ON s.ShiftID = w.ShiftID
                WHERE w.AvailabilityID = @RegistrationID AND w.Status = N'Pending';
                """;
            int regEmployeeId;
            int regShiftId;
            DateTime regDate;
            int requiredStaff;
            int currentAssignedCount;

            await using (var getCommand = new SqlCommand(getRegSql, connection, sqlTransaction))
            {
                getCommand.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
                await using var reader = await getCommand.ExecuteReaderAsync(cancellationToken);
                if (!await reader.ReadAsync(cancellationToken))
                    return Results.Conflict(new { message = "Registration request is no longer pending." });

                regEmployeeId = reader.GetInt32(0);
                regShiftId = reader.GetInt32(1);
                regDate = reader.GetDateTime(2);
                requiredStaff = reader.GetInt32(3);
                currentAssignedCount = reader.GetInt32(4);
            }

            // Kiểm tra sức chứa khi duyệt
            if (request.Status == "Approved" && currentAssignedCount >= requiredStaff)
            {
                return Results.Conflict(new { message = $"Ca làm này vào ngày {regDate:yyyy-MM-dd} đã đủ số lượng nhân viên ({currentAssignedCount}/{requiredStaff}). Không thể duyệt thêm." });
            }

            // Cập nhật trạng thái duyệt đơn
            const string updateRegSql = "UPDATE dbo.WorkAvailabilities SET Status = @Status WHERE AvailabilityID = @RegistrationID;";
            await using (var updateCommand = new SqlCommand(updateRegSql, connection, sqlTransaction))
            {
                updateCommand.Parameters.Add("@Status", SqlDbType.NVarChar, 20).Value = request.Status;
                updateCommand.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
                await updateCommand.ExecuteNonQueryAsync(cancellationToken);
            }

            // Nếu Approved -> Tự động đưa lên bảng phân công (Assignments) ở dạng Draft
            if (request.Status == "Approved")
            {
                const string assignSql = """
                    IF NOT EXISTS (
                        SELECT 1 FROM dbo.Assignments
                        WHERE EmployeeID = @EmployeeID AND ShiftID = @ShiftID AND ShiftDate = @ShiftDate AND Status <> N'Cancelled'
                    )
                    BEGIN
                        INSERT INTO dbo.Assignments (EmployeeID, ShiftID, ShiftDate, AreaID, AssignedBy, AssignedAt, Status)
                        VALUES (@EmployeeID, @ShiftID, @ShiftDate, NULL, @AssignedBy, SYSUTCDATETIME(), N'Draft');
                    END;
                    """;
                await using var assignCommand = new SqlCommand(assignSql, connection, sqlTransaction);
                assignCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = regEmployeeId;
                assignCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = regShiftId;
                assignCommand.Parameters.Add("@ShiftDate", SqlDbType.Date).Value = regDate.Date;
                assignCommand.Parameters.Add("@AreaID", SqlDbType.Int).Value = request.AreaId.HasValue ? request.AreaId.Value : (object)DBNull.Value;
                assignCommand.Parameters.Add("@AssignedBy", SqlDbType.Int).Value = managerId;
                await assignCommand.ExecuteNonQueryAsync(cancellationToken);
            }

            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        });
    }

    private static bool CanUseShiftManagement(ClaimsPrincipal user) =>
        CanManage(user) || CanRegister(user);

    private static bool CanManage(ClaimsPrincipal user)
    {
        var role = user.FindFirstValue(ClaimTypes.Role)?.ToLowerInvariant() ?? "";
        return role is "manager" or "owner" or "admin";
    }

    private static bool CanRegister(ClaimsPrincipal user)
    {
        var role = user.FindFirstValue(ClaimTypes.Role)?.ToLowerInvariant() ?? "";
        return role is "staff" or "kitchen";
    }

    private static int? GetEmployeeId(ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static bool IsMonday(DateOnly date) => date.DayOfWeek == DayOfWeek.Monday;

    private static Dictionary<string, string[]>? ValidateShift(ShiftRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.ShiftName) || request.ShiftName.Trim().Length > 50)
            errors["shiftName"] = ["Shift name is required and must not exceed 50 characters."];
        if (request.StartTime == request.EndTime)
            errors["time"] = ["Start and end time cannot be the same."];
        if (request.RequiredStaff < 1 || request.RequiredStaff > 200)
            errors["requiredStaff"] = ["Required staff must be between 1 and 200."];
        return errors.Count == 0 ? null : errors;
    }

    private static void AddShiftParameters(SqlCommand command, ShiftRequest request)
    {
        command.Parameters.Add("@ShiftName", SqlDbType.NVarChar, 50).Value = request.ShiftName.Trim();
        command.Parameters.Add("@StartTime", SqlDbType.Time).Value = request.StartTime;
        command.Parameters.Add("@EndTime", SqlDbType.Time).Value = request.EndTime;
        command.Parameters.Add("@RequiredStaff", SqlDbType.Int).Value = request.RequiredStaff;
        command.Parameters.Add("@RegistrationOpen", SqlDbType.Bit).Value = request.RegistrationOpen;
    }

    private static ShiftResponse ReadShift(SqlDataReader reader) => new(
        reader.GetInt32(0),
        reader.GetString(1),
        reader.GetTimeSpan(2),
        reader.GetTimeSpan(3),
        reader.GetInt32(4),
        reader.GetString(5),
        reader.GetBoolean(6));

    public sealed record ShiftRequest(string ShiftName, TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff, bool RegistrationOpen);
    public sealed record ShiftResponse(int ShiftId, string ShiftName, TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff, string Status, bool RegistrationOpen);

    public sealed record ShiftAssignmentInput(int EmployeeId, int? AreaId);
    public sealed record ScheduleShiftRequest(int ShiftId, DateOnly WorkDate, ShiftAssignmentInput[]? AssignedStaff, int[]? EmployeeIds);
    public sealed record SaveScheduleRequest(ScheduleShiftRequest[] Assignments);

    public sealed record ScheduleAssignmentResponse(
        int AssignmentId,
        int ShiftId,
        string ShiftName,
        DateOnly WorkDate,
        TimeSpan StartTime,
        TimeSpan EndTime,
        int RequiredStaff,
        int EmployeeId,
        string EmployeeName,
        string Status,
        int? AssignedBy,
        DateTime AssignedAt,
        int? AreaId,
        string? AreaName,
        string RoleName);

    public sealed record RegisterShiftRequest(int ShiftId, DateOnly WorkDate, string? Note);
    public sealed record UpdateRegistrationRequest(string? Note);
    public sealed record ReviewRegistrationRequest(string Status, int? AreaId = null);
    public sealed record ShiftRegistrationResponse(
        int RegistrationId,
        int ShiftId,
        string ShiftName,
        int EmployeeId,
        string EmployeeName,
        DateOnly WorkDate,
        TimeSpan StartTime,
        TimeSpan EndTime,
        string Status,
        string? Note,
        DateTime RegisteredAt,
        string RoleName);
}