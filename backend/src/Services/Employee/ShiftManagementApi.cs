using System.Data;
using System.Security.Claims;
using Microsoft.Data.SqlClient;

namespace backend.src.Services.Employee;

public static class ShiftManagementApi
{
    public static void Map(WebApplication app, string connectionString)
    {
        var routes = app.MapGroup("/api").RequireAuthorization();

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
            await using var currentCommand = new SqlCommand(
                """
                SELECT s.StartTime, s.EndTime,
                       ISNULL((
                           SELECT TOP (1) COUNT(*)
                           FROM dbo.Assignments
                           WHERE ShiftID = s.ShiftID AND Status <> N'Cancelled'
                           GROUP BY ShiftDate
                           ORDER BY COUNT(*) DESC
                       ), 0)
                FROM dbo.Shifts s WITH (UPDLOCK, HOLDLOCK)
                WHERE s.ShiftID = @ShiftID AND s.Status <> N'Cancelled';
                """,
                connection,
                sqlTransaction);
            currentCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            await using (var reader = await currentCommand.ExecuteReaderAsync(cancellationToken))
            {
                if (!await reader.ReadAsync(cancellationToken))
                    return Results.NotFound(new { message = $"Shift {id} was not found." });
                var hasAssignments = reader.GetInt32(2) > 0;
                var timeChanged = reader.GetTimeSpan(0) != request.StartTime || reader.GetTimeSpan(1) != request.EndTime;
                if (hasAssignments && timeChanged)
                    return Results.Conflict(new { message = "Shift times cannot be changed after employees have been assigned. Create a new shift instead." });
                if (request.RequiredStaff < reader.GetInt32(2))
                    return Results.Conflict(new { message = "Required staff cannot be lower than the number of employees already assigned to a shift." });
            }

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
            await command.ExecuteNonQueryAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        });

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
            await using var command = new SqlCommand(
                """
                SELECT CASE WHEN
                    EXISTS (SELECT 1 FROM dbo.Assignments WHERE ShiftID = @ShiftID)
                    OR EXISTS (SELECT 1 FROM dbo.WorkAvailabilities WHERE ShiftID = @ShiftID)
                THEN 1 ELSE 0 END
                FROM dbo.Shifts WITH (UPDLOCK, HOLDLOCK)
                WHERE ShiftID = @ShiftID AND Status <> N'Cancelled';
                """,
                connection,
                sqlTransaction);
            command.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            var result = await command.ExecuteScalarAsync(cancellationToken);
            if (result is null)
                return Results.NotFound(new { message = $"Shift {id} was not found." });

            var hasHistory = Convert.ToInt32(result) == 1;
            await using var deleteCommand = new SqlCommand(
                hasHistory
                    ? "UPDATE dbo.Shifts SET Status = N'Cancelled', RegistrationOpen = 0 WHERE ShiftID = @ShiftID;"
                    : "DELETE FROM dbo.Shifts WHERE ShiftID = @ShiftID;",
                connection,
                sqlTransaction);
            deleteCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
            await deleteCommand.ExecuteNonQueryAsync(cancellationToken);
            if (hasHistory)
            {
                await using var cancelAssignments = new SqlCommand(
                    "UPDATE dbo.Assignments SET Status = N'Cancelled' WHERE ShiftID = @ShiftID AND Status <> N'Cancelled';",
                    connection,
                    sqlTransaction);
                cancelAssignments.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
                await cancelAssignments.ExecuteNonQueryAsync(cancellationToken);

                await using var cancelRegistrations = new SqlCommand(
                    "UPDATE dbo.WorkAvailabilities SET Status = N'Cancelled' WHERE ShiftID = @ShiftID AND Status IN (N'Pending', N'Approved');",
                    connection,
                    sqlTransaction);
                cancelRegistrations.Parameters.Add("@ShiftID", SqlDbType.Int).Value = id;
                await cancelRegistrations.ExecuteNonQueryAsync(cancellationToken);
            }
            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { action = hasHistory ? "cancelled" : "deleted" });
        });

        routes.MapGet("/shift-employees", async (HttpContext context, CancellationToken cancellationToken) =>
        {
            var roleName = context.User.FindFirstValue(ClaimTypes.Role);
            if (!CanManage(context.User)) return Results.Forbid();
            var departmentId = GetDepartmentId(context.User);
            if (roleName == "Manager" && departmentId is null)
                return Results.Problem("Assign this Manager to a department before creating the schedule.", statusCode: StatusCodes.Status403Forbidden);

            const string sql = """
                SELECT e.EmployeeID, e.FullName, r.RoleName, e.DepartmentID
                FROM dbo.Employees e
                INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
                WHERE e.IsActive = 1
                  AND r.RoleName IN (N'Staff', N'Kitchen')
                  AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID)
                ORDER BY e.FullName, e.EmployeeID;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            var employees = new List<object>();
            while (await reader.ReadAsync(cancellationToken))
            {
                employees.Add(new
                {
                    employeeId = reader.GetInt32(0),
                    fullName = reader.GetString(1),
                    roleName = reader.GetString(2),
                    departmentId = reader.IsDBNull(3) ? (int?)null : reader.GetInt32(3)
                });
            }
            return Results.Ok(employees);
        });

        routes.MapGet("/shift-schedules", async (
            DateOnly weekStart,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });
            if (!CanUseShiftManagement(context.User)) return Results.Forbid();
            var employeeId = GetEmployeeId(context.User);
            if (!CanManage(context.User) && employeeId is null) return Results.Unauthorized();
            var roleName = context.User.FindFirstValue(ClaimTypes.Role);
            var departmentId = GetDepartmentId(context.User);
            if (roleName == "Manager" && departmentId is null)
                return Results.Problem("Assign this Manager to a department before viewing the schedule.", statusCode: StatusCodes.Status403Forbidden);
            const string sql = """
                SELECT a.AssignmentID, a.ShiftID, s.ShiftName, a.ShiftDate,
                       s.StartTime, s.EndTime, s.RequiredStaff, a.EmployeeID, e.FullName,
                       a.Status, a.AssignedBy, a.AssignedAt
                FROM dbo.Assignments a
                INNER JOIN dbo.Shifts s ON s.ShiftID = a.ShiftID
                INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND a.Status <> N'Cancelled'
                  AND (@CanManage = 0 AND a.Status = N'Published' AND a.EmployeeID = @EmployeeID
                       OR @CanManage = 1 AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID))
                ORDER BY a.ShiftDate, s.StartTime, e.FullName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@CanManage", SqlDbType.Bit).Value = CanManage(context.User);
            command.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId ?? (object)DBNull.Value;
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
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
                    reader.GetDateTime(11)));
            }
            return Results.Ok(assignments);
        });

        routes.MapPut("/shift-schedules/{weekStart}", async (
            DateOnly weekStart,
            SaveScheduleRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });
            var managerId = GetEmployeeId(context.User);
            if (managerId is null) return Results.Problem("The manager account is missing an employee ID.", statusCode: StatusCodes.Status403Forbidden);
            if (request.Assignments is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["assignments"] = ["Assignments are required."] });
            if (context.User.FindFirstValue(ClaimTypes.Role) == "Manager" && GetDepartmentId(context.User) is null)
                return Results.Problem("Assign this Manager to a department before saving the schedule.", statusCode: StatusCodes.Status403Forbidden);

            var requested = request.Assignments;
            var validation = ValidateScheduleRequest(weekStart, requested);
            if (validation is not null) return Results.ValidationProblem(validation);
            var employeeIds = requested.SelectMany(item => item.EmployeeIds).Distinct().ToArray();
            var shiftIds = requested.Select(item => item.ShiftId).Distinct().ToArray();
            var departmentId = GetDepartmentId(context.User);

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;
            var shifts = await LoadShifts(connection, sqlTransaction, shiftIds, cancellationToken);
            if (shifts.Count != shiftIds.Length)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["shiftId"] = ["One or more selected shifts are unavailable."] });

            var employees = await LoadEmployees(connection, sqlTransaction, employeeIds, cancellationToken);
            if (employees.Count != employeeIds.Length || employees.Any(employee =>
                    !IsAssignableEmployee(employee.RoleName) ||
                    !IsElevated(context.User) && employee.DepartmentId != departmentId))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["employeeIds"] = ["Choose active employees in your department."] });

            var proposed = requested.SelectMany(item => item.EmployeeIds.Select(employeeId =>
                new ProposedAssignment(item.ShiftId, item.WorkDate, employeeId, shifts[item.ShiftId].StartTime, shifts[item.ShiftId].EndTime))).ToList();
            var capacityExceeded = requested.Any(item => item.EmployeeIds.Length > shifts[item.ShiftId].RequiredStaff);
            if (capacityExceeded)
                return Results.Conflict(new { message = "A shift cannot have more employees assigned than its required staff capacity." });

            var overlap = await HasScheduleConflict(
                connection,
                sqlTransaction,
                proposed,
                weekStart,
                cancellationToken);
            if (overlap)
                return Results.Conflict(new { message = "An employee cannot be assigned to overlapping shifts." });

            await using (var deleteCommand = new SqlCommand(
                """
                DELETE a
                FROM dbo.Assignments a
                INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID);
                """,
                connection,
                sqlTransaction))
            {
                deleteCommand.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
                deleteCommand.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
                deleteCommand.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
                await deleteCommand.ExecuteNonQueryAsync(cancellationToken);
            }

            foreach (var item in requested)
            {
                foreach (var employeeId in item.EmployeeIds)
                {
                    await using var insertCommand = new SqlCommand(
                        """
                        INSERT INTO dbo.Assignments (EmployeeID, ShiftID, ShiftDate, AssignedBy, AssignedAt, Status)
                        VALUES (@EmployeeID, @ShiftID, @ShiftDate, @AssignedBy, SYSUTCDATETIME(), N'Draft');
                        """,
                        connection,
                        sqlTransaction);
                    insertCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId;
                    insertCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = item.ShiftId;
                    insertCommand.Parameters.Add("@ShiftDate", SqlDbType.Date).Value = item.WorkDate.ToDateTime(TimeOnly.MinValue);
                    insertCommand.Parameters.Add("@AssignedBy", SqlDbType.Int).Value = managerId.Value;
                    await insertCommand.ExecuteNonQueryAsync(cancellationToken);
                }
            }

            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { status = "Draft", assignments = proposed.Count });
        });

        routes.MapPost("/shift-schedules/{weekStart}/publish", async (
            DateOnly weekStart,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (!IsMonday(weekStart)) return Results.BadRequest(new { message = "weekStart must be a Monday." });
            var departmentId = GetDepartmentId(context.User);
            if (context.User.FindFirstValue(ClaimTypes.Role) == "Manager" && departmentId is null)
                return Results.Problem("Assign this Manager to a department before publishing the schedule.", statusCode: StatusCodes.Status403Forbidden);
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;
            var draftAssignments = new List<ProposedAssignment>();
            var draftCapacity = new Dictionary<(int ShiftId, DateOnly WorkDate), (int Count, int RequiredStaff)>();
            var inactiveEmployeeFound = false;
            var unavailableShiftFound = false;
            var draftValidationCommand = new SqlCommand(
                """
                SELECT a.ShiftID, a.ShiftDate, a.EmployeeID, s.StartTime, s.EndTime,
                       s.RequiredStaff, s.Status, e.IsActive
                FROM dbo.Assignments a
                INNER JOIN dbo.Shifts s ON s.ShiftID = a.ShiftID
                INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND a.Status = N'Draft'
                  AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID);
                """,
                connection,
                sqlTransaction);
            draftValidationCommand.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
            draftValidationCommand.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            draftValidationCommand.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
            await using (var reader = await draftValidationCommand.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    var shiftDate = DateOnly.FromDateTime(reader.GetDateTime(1));
                    var shiftId = reader.GetInt32(0);
                    var startTime = reader.GetTimeSpan(3);
                    var endTime = reader.GetTimeSpan(4);
                    var requiredStaff = reader.GetInt32(5);
                    draftAssignments.Add(new ProposedAssignment(
                        shiftId,
                        shiftDate,
                        reader.GetInt32(2),
                        startTime,
                        endTime));
                    var capacityKey = (shiftId, shiftDate);
                    var currentCapacity = draftCapacity.GetValueOrDefault(capacityKey);
                    draftCapacity[capacityKey] = (currentCapacity.Count + 1, requiredStaff);
                    if (!reader.GetBoolean(7)) inactiveEmployeeFound = true;
                    if (reader.GetString(6) != "Open") unavailableShiftFound = true;
                }
            }
            if (draftAssignments.Count == 0)
                return Results.Conflict(new { message = "Save at least one assignment before publishing the schedule." });
            if (inactiveEmployeeFound)
                return Results.Conflict(new { message = "Remove inactive employees from the draft before publishing." });
            if (unavailableShiftFound)
                return Results.Conflict(new { message = "A shift in this draft is no longer available. Update the schedule before publishing." });

            if (draftCapacity.Values.Any(capacity => capacity.Count > capacity.RequiredStaff))
                return Results.Conflict(new { message = "A shift exceeds its current required staff capacity." });

            if (await HasScheduleConflict(connection, sqlTransaction, draftAssignments, weekStart, cancellationToken))
                return Results.Conflict(new { message = "An employee cannot be assigned to overlapping shifts." });

            await using var publishCommand = new SqlCommand(
                """
                UPDATE a
                SET Status = N'Published'
                FROM dbo.Assignments a
                INNER JOIN dbo.Employees e ON e.EmployeeID = a.EmployeeID
                WHERE a.ShiftDate >= @WeekStart AND a.ShiftDate < DATEADD(day, 7, @WeekStart)
                  AND a.Status = N'Draft'
                  AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID);
                """,
                connection,
                sqlTransaction);
            publishCommand.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
            publishCommand.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            publishCommand.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = departmentId ?? (object)DBNull.Value;
            var count = await publishCommand.ExecuteNonQueryAsync(cancellationToken);

            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { status = "Published", assignments = count });
        });

        routes.MapGet("/shift-registrations", async (
            DateOnly from,
            DateOnly to,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanUseShiftManagement(context.User)) return Results.Forbid();
            if (to < from || to.DayNumber - from.DayNumber > 62)
                return Results.BadRequest(new { message = "Choose a date range of at most 63 days." });
            var employeeId = GetEmployeeId(context.User);
            if (!CanManage(context.User) && employeeId is null) return Results.Unauthorized();
            if (context.User.FindFirstValue(ClaimTypes.Role) == "Manager" && GetDepartmentId(context.User) is null)
                return Results.Problem("Assign this Manager to a department before reviewing registrations.", statusCode: StatusCodes.Status403Forbidden);
            const string sql = """
                SELECT w.AvailabilityID, w.ShiftID, s.ShiftName, w.EmployeeID, e.FullName,
                       w.AvailableDate, s.StartTime, s.EndTime, w.Status, w.Note, w.RegisteredAt
                FROM dbo.WorkAvailabilities w
                INNER JOIN dbo.Shifts s ON s.ShiftID = w.ShiftID
                INNER JOIN dbo.Employees e ON e.EmployeeID = w.EmployeeID
                WHERE w.AvailableDate >= @From AND w.AvailableDate < DATEADD(day, 1, @To)
                  AND (@CanManage = 0 AND w.EmployeeID = @EmployeeID
                       OR @CanManage = 1 AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID))
                ORDER BY w.AvailableDate, s.StartTime, e.FullName;
                """;
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@From", SqlDbType.Date).Value = from.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@To", SqlDbType.Date).Value = to.ToDateTime(TimeOnly.MinValue);
            command.Parameters.Add("@CanManage", SqlDbType.Bit).Value = CanManage(context.User);
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId ?? (object)DBNull.Value;
            command.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = GetDepartmentId(context.User) ?? (object)DBNull.Value;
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
                    reader.GetDateTime(10)));
            }
            return Results.Ok(registrations);
        });

        routes.MapPost("/shift-registrations", async (
            RegisterShiftRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanRegister(context.User)) return Results.Forbid();
            if (request.ShiftId <= 0 || request.Note?.Length > 500)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["request"] = ["Choose a valid shift and a note of at most 500 characters."] });
            var employeeId = GetEmployeeId(context.User);
            if (employeeId is null) return Results.Unauthorized();
            if (request.WorkDate < DateOnly.FromDateTime(DateTime.Today))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["workDate"] = ["You cannot register for a past shift."] });

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var sqlTransaction = (SqlTransaction)transaction;
            const string shiftSql = """
                SELECT RegistrationOpen, Status, StartTime, EndTime
                FROM dbo.Shifts WITH (UPDLOCK, HOLDLOCK)
                WHERE ShiftID = @ShiftID;
                """;
            TimeSpan shiftStart;
            TimeSpan shiftEnd;
            await using (var shiftCommand = new SqlCommand(shiftSql, connection, sqlTransaction))
            {
                shiftCommand.Parameters.Add("@ShiftID", SqlDbType.Int).Value = request.ShiftId;
                await using var reader = await shiftCommand.ExecuteReaderAsync(cancellationToken);
                if (!await reader.ReadAsync(cancellationToken))
                    return Results.NotFound(new { message = "Shift was not found." });
                if (!reader.GetBoolean(0) || reader.GetString(1) != "Open")
                    return Results.Conflict(new { message = "Registration is not open for this shift." });
                shiftStart = reader.GetTimeSpan(2);
                shiftEnd = reader.GetTimeSpan(3);
            }

            const string existingRegistrationSql = """
                SELECT Status
                FROM dbo.WorkAvailabilities WITH (UPDLOCK, HOLDLOCK)
                WHERE EmployeeID = @EmployeeID AND ShiftID = @ShiftID AND AvailableDate = @WorkDate;
                """;
            await using (var existingCommand = new SqlCommand(existingRegistrationSql, connection, sqlTransaction))
            {
                AddRegistrationParameters(existingCommand, request, employeeId.Value);
                var existingStatuses = new List<string>();
                await using var reader = await existingCommand.ExecuteReaderAsync(cancellationToken);
                while (await reader.ReadAsync(cancellationToken))
                {
                    if (!reader.IsDBNull(0)) existingStatuses.Add(reader.GetString(0));
                }
                if (existingStatuses.Any(status => status is "Pending" or "Approved"))
                    return Results.Conflict(new { message = "You already have an active registration for this shift." });
            }

            var requestedInterval = ToInterval(employeeId.Value, request.WorkDate, shiftStart, shiftEnd);
            await using (var publishedCommand = new SqlCommand(
                """
                SELECT a.ShiftDate, s.StartTime, s.EndTime
                FROM dbo.Assignments a
                INNER JOIN dbo.Shifts s ON s.ShiftID = a.ShiftID
                WHERE a.EmployeeID = @EmployeeID
                  AND a.ShiftDate >= DATEADD(day, -1, @WorkDate)
                  AND a.ShiftDate <= @WorkDate
                  AND a.Status = N'Published';
                """,
                connection,
                sqlTransaction))
            {
                publishedCommand.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
                publishedCommand.Parameters.Add("@WorkDate", SqlDbType.Date).Value = request.WorkDate.ToDateTime(TimeOnly.MinValue);
                await using var reader = await publishedCommand.ExecuteReaderAsync(cancellationToken);
                while (await reader.ReadAsync(cancellationToken))
                {
                    var assignedInterval = ToInterval(
                        employeeId.Value,
                        DateOnly.FromDateTime(reader.GetDateTime(0)),
                        reader.GetTimeSpan(1),
                        reader.GetTimeSpan(2));
                    if (assignedInterval.Start < requestedInterval.End && requestedInterval.Start < assignedInterval.End)
                        return Results.Conflict(new { message = "You already have an overlapping published shift." });
                }
            }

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
            await using (var registrationCommand = new SqlCommand(registrationSql, connection, sqlTransaction))
            {
                AddRegistrationParameters(registrationCommand, request, employeeId.Value);
                await registrationCommand.ExecuteNonQueryAsync(cancellationToken);
            }
            await transaction.CommitAsync(cancellationToken);
            return Results.Ok(new { status = "Pending" });
        });

        routes.MapPut("/shift-registrations/{id:int}", async (
            int id,
            UpdateRegistrationRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanRegister(context.User)) return Results.Forbid();
            if (request.Note?.Length > 500)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["note"] = ["Note must not exceed 500 characters."] });
            var employeeId = GetEmployeeId(context.User);
            if (employeeId is null) return Results.Unauthorized();
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = new SqlCommand(
                """
                UPDATE dbo.WorkAvailabilities
                SET Note = @Note
                WHERE AvailabilityID = @RegistrationID
                  AND EmployeeID = @EmployeeID AND Status = N'Pending';
                """,
                connection);
            command.Parameters.Add("@Note", SqlDbType.NVarChar, 500).Value = request.Note ?? (object)DBNull.Value;
            command.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
            return await command.ExecuteNonQueryAsync(cancellationToken) == 0
                ? Results.Conflict(new { message = "Only your pending registration can be edited." })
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
                WHERE AvailabilityID = @RegistrationID
                  AND EmployeeID = @EmployeeID AND Status IN (N'Pending', N'Approved');
                """,
                connection);
            command.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
            command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId.Value;
            return await command.ExecuteNonQueryAsync(cancellationToken) == 0
                ? Results.Conflict(new { message = "Only your pending registration can be cancelled." })
                : Results.NoContent();
        });

        routes.MapPatch("/shift-registrations/{id:int}/review", async (
            int id,
            ReviewRegistrationRequest request,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!CanManage(context.User)) return Results.Forbid();
            if (request.Status is not ("Approved" or "Rejected"))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["status"] = ["Status must be Approved or Rejected."] });
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(cancellationToken);
            const string sql = """
                UPDATE w
                SET Status = @Status
                FROM dbo.WorkAvailabilities w
                INNER JOIN dbo.Employees e ON e.EmployeeID = w.EmployeeID
                WHERE w.AvailabilityID = @RegistrationID AND w.Status = N'Pending'
                  AND (@IsElevated = 1 OR e.DepartmentID = @DepartmentID);
                """;
            await using var command = new SqlCommand(sql, connection);
            command.Parameters.Add("@Status", SqlDbType.NVarChar, 20).Value = request.Status;
            command.Parameters.Add("@RegistrationID", SqlDbType.Int).Value = id;
            command.Parameters.Add("@IsElevated", SqlDbType.Bit).Value = IsElevated(context.User);
            command.Parameters.Add("@DepartmentID", SqlDbType.Int).Value = GetDepartmentId(context.User) ?? (object)DBNull.Value;
            return await command.ExecuteNonQueryAsync(cancellationToken) == 0
                ? Results.Conflict(new { message = "Registration is no longer pending or is outside your department." })
                : Results.NoContent();
        });
    }

    private static bool CanUseShiftManagement(ClaimsPrincipal user) =>
        CanManage(user) || CanRegister(user);

    private static bool CanManage(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.Role) is "Manager" or "Owner" or "Admin";

    private static bool IsElevated(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.Role) is "Owner" or "Admin";

    private static bool CanRegister(ClaimsPrincipal user) =>
        user.FindFirstValue(ClaimTypes.Role) is "Staff" or "Kitchen";

    private static bool IsAssignableEmployee(string roleName) =>
        roleName is "Staff" or "Kitchen";

    private static int? GetEmployeeId(ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private static int? GetDepartmentId(ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue("departmentId"), out var id) ? id : null;

    private static bool IsMonday(DateOnly date) => date.DayOfWeek == DayOfWeek.Monday;

    private static Dictionary<string, string[]>? ValidateShift(ShiftRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.ShiftName) || request.ShiftName.Trim().Length > 50)
            errors["shiftName"] = ["Shift name is required and must not exceed 50 characters."];
        if (request.StartTime < TimeSpan.Zero || request.StartTime >= TimeSpan.FromDays(1) ||
            request.EndTime < TimeSpan.Zero || request.EndTime >= TimeSpan.FromDays(1) ||
            request.StartTime == request.EndTime)
            errors["time"] = ["Choose valid start and end times. Start and end cannot be the same."];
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

    private static Dictionary<string, string[]>? ValidateScheduleRequest(
        DateOnly weekStart,
        IReadOnlyCollection<ScheduleShiftRequest> assignments)
    {
        var errors = new Dictionary<string, string[]>();
        var end = weekStart.AddDays(7);
        if (assignments.Any(item =>
                item.ShiftId <= 0 || item.WorkDate < weekStart || item.WorkDate >= end ||
                item.EmployeeIds is null || item.EmployeeIds.Any(id => id <= 0)))
            errors["assignments"] = ["Each assignment must use a valid shift, employee, and date within the selected week."];
        if (errors.ContainsKey("assignments")) return errors;
        if (assignments.GroupBy(item => (item.ShiftId, item.WorkDate)).Any(group => group.Count() > 1))
            errors["assignments"] = ["Each shift may appear only once per day in the submitted schedule."];
        if (assignments.Any(item => item.EmployeeIds.Distinct().Count() != item.EmployeeIds.Length))
            errors["employeeIds"] = ["An employee cannot be listed more than once for the same shift."];
        return errors.Count == 0 ? null : errors;
    }

    private static async Task<Dictionary<int, ShiftWorkInfo>> LoadShifts(
        SqlConnection connection,
        SqlTransaction transaction,
        int[] ids,
        CancellationToken cancellationToken)
    {
        var shifts = new Dictionary<int, ShiftWorkInfo>();
        if (ids.Length == 0) return shifts;
        var parameters = ids.Select((_, index) => $"@Shift{index}").ToArray();
        await using var command = new SqlCommand(
            $"SELECT ShiftID, StartTime, EndTime, RequiredStaff FROM dbo.Shifts WHERE Status = N'Open' AND ShiftID IN ({string.Join(", ", parameters)});",
            connection,
            transaction);
        for (var index = 0; index < ids.Length; index++)
            command.Parameters.Add(parameters[index], SqlDbType.Int).Value = ids[index];
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            shifts.Add(reader.GetInt32(0), new ShiftWorkInfo(reader.GetTimeSpan(1), reader.GetTimeSpan(2), reader.GetInt32(3)));
        return shifts;
    }

    private static async Task<List<EmployeeWorkInfo>> LoadEmployees(
        SqlConnection connection,
        SqlTransaction transaction,
        int[] ids,
        CancellationToken cancellationToken)
    {
        var employees = new List<EmployeeWorkInfo>();
        if (ids.Length == 0) return employees;
        var parameters = ids.Select((_, index) => $"@Employee{index}").ToArray();
        await using var command = new SqlCommand(
            $"""
            SELECT e.EmployeeID, r.RoleName, e.DepartmentID
            FROM dbo.Employees e
            INNER JOIN dbo.Roles r ON r.RoleID = e.RoleID
            WHERE e.IsActive = 1 AND e.EmployeeID IN ({string.Join(", ", parameters)});
            """,
            connection,
            transaction);
        for (var index = 0; index < ids.Length; index++)
            command.Parameters.Add(parameters[index], SqlDbType.Int).Value = ids[index];
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            employees.Add(new EmployeeWorkInfo(reader.GetInt32(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetInt32(2)));
        return employees;
    }

    private static async Task<bool> HasScheduleConflict(
        SqlConnection connection,
        SqlTransaction transaction,
        IReadOnlyCollection<ProposedAssignment> proposed,
        DateOnly weekStart,
        CancellationToken cancellationToken)
    {
        var intervals = new List<AssignmentInterval>();
        foreach (var assignment in proposed)
            intervals.Add(ToInterval(assignment.EmployeeId, assignment.WorkDate, assignment.StartTime, assignment.EndTime));

        await using var command = new SqlCommand(
            """
            SELECT a.EmployeeID, a.ShiftDate, s.StartTime, s.EndTime
            FROM dbo.Assignments a
            INNER JOIN dbo.Shifts s ON s.ShiftID = a.ShiftID
            WHERE a.ShiftDate >= DATEADD(day, -1, @WeekStart)
              AND a.ShiftDate < DATEADD(day, 8, @WeekStart)
              AND a.ShiftDate NOT BETWEEN @WeekStart AND DATEADD(day, 6, @WeekStart)
              AND a.Status <> N'Cancelled';
            """,
            connection,
            transaction);
        command.Parameters.Add("@WeekStart", SqlDbType.Date).Value = weekStart.ToDateTime(TimeOnly.MinValue);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            intervals.Add(ToInterval(
                reader.GetInt32(0),
                DateOnly.FromDateTime(reader.GetDateTime(1)),
                reader.GetTimeSpan(2),
                reader.GetTimeSpan(3)));

        foreach (var employeeIntervals in intervals
                     .GroupBy(interval => interval.EmployeeId)
                     .Select(group => group.OrderBy(interval => interval.Start)))
        {
            var latestEnd = DateTime.MinValue;
            foreach (var interval in employeeIntervals)
            {
                if (interval.Start < latestEnd) return true;
                if (interval.End > latestEnd) latestEnd = interval.End;
            }
        }
        return false;
    }

    private static AssignmentInterval ToInterval(int employeeId, DateOnly date, TimeSpan start, TimeSpan end)
    {
        var startAt = date.ToDateTime(TimeOnly.MinValue).Add(start);
        var endAt = date.ToDateTime(TimeOnly.MinValue).Add(end);
        if (end <= start) endAt = endAt.AddDays(1);
        return new AssignmentInterval(employeeId, startAt, endAt);
    }

    private static void AddRegistrationParameters(SqlCommand command, RegisterShiftRequest request, int employeeId)
    {
        command.Parameters.Add("@EmployeeID", SqlDbType.Int).Value = employeeId;
        command.Parameters.Add("@ShiftID", SqlDbType.Int).Value = request.ShiftId;
        command.Parameters.Add("@WorkDate", SqlDbType.Date).Value = request.WorkDate.ToDateTime(TimeOnly.MinValue);
        command.Parameters.Add("@Note", SqlDbType.NVarChar, 500).Value = request.Note ?? (object)DBNull.Value;
    }

    private sealed record ShiftWorkInfo(TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff);
    private sealed record EmployeeWorkInfo(int EmployeeId, string RoleName, int? DepartmentId);
    private sealed record ProposedAssignment(int ShiftId, DateOnly WorkDate, int EmployeeId, TimeSpan StartTime, TimeSpan EndTime);
    private sealed record AssignmentInterval(int EmployeeId, DateTime Start, DateTime End);

    public sealed record ShiftRequest(string ShiftName, TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff, bool RegistrationOpen);
    public sealed record ShiftResponse(int ShiftId, string ShiftName, TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff, string Status, bool RegistrationOpen);
    public sealed record ScheduleShiftRequest(int ShiftId, DateOnly WorkDate, int[] EmployeeIds);
    public sealed record SaveScheduleRequest(ScheduleShiftRequest[] Assignments);
    public sealed record ScheduleAssignmentResponse(int AssignmentId, int ShiftId, string ShiftName, DateOnly WorkDate, TimeSpan StartTime, TimeSpan EndTime, int RequiredStaff, int EmployeeId, string EmployeeName, string Status, int? AssignedBy, DateTime AssignedAt);
    public sealed record RegisterShiftRequest(int ShiftId, DateOnly WorkDate, string? Note);
    public sealed record UpdateRegistrationRequest(string? Note);
    public sealed record ReviewRegistrationRequest(string Status);
    public sealed record ShiftRegistrationResponse(int RegistrationId, int ShiftId, string ShiftName, int EmployeeId, string EmployeeName, DateOnly WorkDate, TimeSpan StartTime, TimeSpan EndTime, string Status, string? Note, DateTime RegisteredAt);
}
