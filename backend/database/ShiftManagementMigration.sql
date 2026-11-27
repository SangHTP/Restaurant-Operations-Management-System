USE [RestaurantDB_Final];
GO

IF COL_LENGTH('dbo.Shifts', 'RequiredStaff') IS NULL
BEGIN
    ALTER TABLE dbo.Shifts
        ADD RequiredStaff int NOT NULL
            CONSTRAINT DF_Shifts_RequiredStaff DEFAULT (6);
END;
GO

IF COL_LENGTH('dbo.Shifts', 'RegistrationOpen') IS NULL
BEGIN
    ALTER TABLE dbo.Shifts
        ADD RegistrationOpen bit NOT NULL
            CONSTRAINT DF_Shifts_RegistrationOpen DEFAULT (0);
END;
GO

IF COL_LENGTH('dbo.Shifts', 'Status') IS NULL
BEGIN
    ALTER TABLE dbo.Shifts
        ADD Status nvarchar(20) NOT NULL
            CONSTRAINT DF_Shifts_Status DEFAULT (N'Open');
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Shifts_RequiredStaff')
BEGIN
    ALTER TABLE dbo.Shifts
        ADD CONSTRAINT CK_Shifts_RequiredStaff CHECK (RequiredStaff > 0);
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Shifts_Status')
BEGIN
    ALTER TABLE dbo.Shifts
        ADD CONSTRAINT CK_Shifts_Status CHECK (Status IN (N'Open', N'Closed', N'Cancelled'));
END;
GO

IF COL_LENGTH('dbo.Assignments', 'AssignedBy') IS NULL
BEGIN
    ALTER TABLE dbo.Assignments ADD AssignedBy int NULL;
    ALTER TABLE dbo.Assignments
        ADD CONSTRAINT FK_Assignments_AssignedBy
            FOREIGN KEY (AssignedBy) REFERENCES dbo.Employees(EmployeeID);
END;
GO

IF COL_LENGTH('dbo.Assignments', 'AssignedAt') IS NULL
BEGIN
    ALTER TABLE dbo.Assignments
        ADD AssignedAt datetime2 NOT NULL
            CONSTRAINT DF_Assignments_AssignedAt DEFAULT (SYSUTCDATETIME());
END;
GO

IF COL_LENGTH('dbo.Assignments', 'Status') IS NULL
BEGIN
    ALTER TABLE dbo.Assignments
        ADD Status nvarchar(20) NOT NULL
            CONSTRAINT DF_Assignments_Status DEFAULT (N'Draft');

    EXEC sys.sp_executesql N'UPDATE dbo.Assignments SET Status = N''Published'';';
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Assignments_Status')
BEGIN
    ALTER TABLE dbo.Assignments
        ADD CONSTRAINT CK_Assignments_Status CHECK (Status IN (N'Draft', N'Published', N'Cancelled'));
END;
GO

IF COL_LENGTH('dbo.WorkAvailabilities', 'RegisteredAt') IS NULL
BEGIN
    ALTER TABLE dbo.WorkAvailabilities
        ADD RegisteredAt datetime2 NOT NULL
            CONSTRAINT DF_WorkAvailabilities_RegisteredAt DEFAULT (SYSUTCDATETIME());
END;
GO

IF COL_LENGTH('dbo.WorkAvailabilities', 'Note') IS NULL
BEGIN
    ALTER TABLE dbo.WorkAvailabilities ADD Note nvarchar(500) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.WorkAvailabilities')
      AND name = 'UX_WorkAvailabilities_Employee_Shift_Date'
)
AND NOT EXISTS (
    SELECT 1
    FROM dbo.WorkAvailabilities
    GROUP BY EmployeeID, ShiftID, AvailableDate
    HAVING COUNT(*) > 1
)
BEGIN
    CREATE UNIQUE INDEX UX_WorkAvailabilities_Employee_Shift_Date
        ON dbo.WorkAvailabilities(EmployeeID, ShiftID, AvailableDate);
END;
GO
