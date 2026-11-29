USE [RestaurantDB_Final];
GO

IF COL_LENGTH('dbo.Accounts', 'AccountType') IS NULL
BEGIN
    ALTER TABLE dbo.Accounts
        ADD AccountType varchar(20) NOT NULL
            CONSTRAINT DF_Accounts_AccountType DEFAULT ('Employee') WITH VALUES;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.Accounts')
      AND definition LIKE '%AccountType%'
)
BEGIN
    ALTER TABLE dbo.Accounts
        ADD CONSTRAINT CK_Accounts_AccountType
        CHECK (AccountType IN ('Employee', 'Customer'));
END;
GO

DECLARE @EmployeeUniqueName sysname;
DECLARE @EmployeeUniqueIsConstraint bit;
SELECT TOP (1)
    @EmployeeUniqueName = i.name,
    @EmployeeUniqueIsConstraint = CASE WHEN kc.object_id IS NULL THEN 0 ELSE 1 END
FROM sys.indexes i
INNER JOIN sys.index_columns ic
    ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1
INNER JOIN sys.columns c
    ON c.object_id = ic.object_id AND c.column_id = ic.column_id
LEFT JOIN sys.key_constraints kc
    ON kc.parent_object_id = i.object_id AND kc.unique_index_id = i.index_id
WHERE i.object_id = OBJECT_ID('dbo.Accounts')
  AND i.is_unique = 1
  AND i.is_primary_key = 0
  AND i.has_filter = 0
  AND c.name = 'EmployeeID'
  AND (SELECT COUNT(*) FROM sys.index_columns k
       WHERE k.object_id = i.object_id AND k.index_id = i.index_id AND k.key_ordinal > 0) = 1;

IF @EmployeeUniqueName IS NOT NULL
BEGIN
    DECLARE @EmployeeDropSql nvarchar(300);
    IF @EmployeeUniqueIsConstraint = 1
        SET @EmployeeDropSql = N'ALTER TABLE dbo.Accounts DROP CONSTRAINT ' + QUOTENAME(@EmployeeUniqueName);
    ELSE
        SET @EmployeeDropSql = N'DROP INDEX ' + QUOTENAME(@EmployeeUniqueName) + N' ON dbo.Accounts';
    EXEC sys.sp_executesql @EmployeeDropSql;
END;
GO

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID('dbo.Accounts')
      AND name = 'EmployeeID'
      AND is_nullable = 0
)
BEGIN
    ALTER TABLE dbo.Accounts ALTER COLUMN EmployeeID int NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.Reservations')
      AND name = 'CK_Reservations_Status'
      AND definition LIKE '%Pending%'
      AND definition LIKE '%Cancelled%'
)
BEGIN
    DECLARE @DropReservationStatusChecks nvarchar(max) = N'';
    SELECT @DropReservationStatusChecks = STRING_AGG(
        N'ALTER TABLE dbo.Reservations DROP CONSTRAINT ' + QUOTENAME(name),
        N'; ')
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.Reservations')
      AND definition LIKE '%Status%';

    IF LEN(@DropReservationStatusChecks) > 0
        EXEC sys.sp_executesql @DropReservationStatusChecks;

    ALTER TABLE dbo.Reservations
        ADD CONSTRAINT CK_Reservations_Status
        CHECK (Status IN (
            'Pending', 'Confirmed', 'Arrived', 'Seated', 'Completed', 'Cancelled',
            N'Chờ xác nhận', N'Đã xác nhận', N'Đã đến', N'Hoàn thành', N'Đã hủy'
        ));
END;
GO

DECLARE @CustomerAccountUniqueName sysname;
DECLARE @CustomerAccountUniqueIsConstraint bit;
SELECT TOP (1)
    @CustomerAccountUniqueName = i.name,
    @CustomerAccountUniqueIsConstraint = CASE WHEN kc.object_id IS NULL THEN 0 ELSE 1 END
FROM sys.indexes i
INNER JOIN sys.index_columns ic
    ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1
INNER JOIN sys.columns c
    ON c.object_id = ic.object_id AND c.column_id = ic.column_id
LEFT JOIN sys.key_constraints kc
    ON kc.parent_object_id = i.object_id AND kc.unique_index_id = i.index_id
WHERE i.object_id = OBJECT_ID('dbo.Customers')
  AND i.is_unique = 1
  AND i.is_primary_key = 0
  AND i.has_filter = 0
  AND c.name = 'AccountID'
  AND (SELECT COUNT(*) FROM sys.index_columns k
       WHERE k.object_id = i.object_id AND k.index_id = i.index_id AND k.key_ordinal > 0) = 1;

IF @CustomerAccountUniqueName IS NOT NULL
BEGIN
    DECLARE @CustomerDropSql nvarchar(300);
    IF @CustomerAccountUniqueIsConstraint = 1
        SET @CustomerDropSql = N'ALTER TABLE dbo.Customers DROP CONSTRAINT ' + QUOTENAME(@CustomerAccountUniqueName);
    ELSE
        SET @CustomerDropSql = N'DROP INDEX ' + QUOTENAME(@CustomerAccountUniqueName) + N' ON dbo.Customers';
    EXEC sys.sp_executesql @CustomerDropSql;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes i
    INNER JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1
    INNER JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    WHERE i.object_id = OBJECT_ID('dbo.Accounts')
      AND i.is_unique = 1
      AND i.has_filter = 1
      AND i.filter_definition LIKE '%IS NOT NULL%'
      AND c.name = 'EmployeeID'
)
BEGIN
    CREATE UNIQUE INDEX UX_Accounts_EmployeeID
        ON dbo.Accounts(EmployeeID)
        WHERE EmployeeID IS NOT NULL;
END;
GO

IF COL_LENGTH('dbo.Accounts', 'CreatedAt') IS NULL
BEGIN
    ALTER TABLE dbo.Accounts
        ADD CreatedAt datetime NOT NULL
            CONSTRAINT DF_Accounts_CreatedAt DEFAULT (GETDATE()) WITH VALUES;
END;
GO

IF COL_LENGTH('dbo.Customers', 'AccountID') IS NULL
    ALTER TABLE dbo.Customers ADD AccountID int NULL;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys fk
    INNER JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
    INNER JOIN sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
    WHERE fk.parent_object_id = OBJECT_ID('dbo.Customers')
      AND fk.referenced_object_id = OBJECT_ID('dbo.Accounts')
      AND c.name = 'AccountID'
)
BEGIN
    ALTER TABLE dbo.Customers
        ADD CONSTRAINT FK_Customers_Accounts_AccountID
        FOREIGN KEY (AccountID) REFERENCES dbo.Accounts(AccountID);
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes i
    INNER JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1
    INNER JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    WHERE i.object_id = OBJECT_ID('dbo.Customers')
      AND i.is_unique = 1
      AND i.has_filter = 1
      AND i.filter_definition LIKE '%IS NOT NULL%'
      AND c.name = 'AccountID'
)
BEGIN
    CREATE UNIQUE INDEX UX_Customers_AccountID
        ON dbo.Customers(AccountID)
        WHERE AccountID IS NOT NULL;
END;
GO

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID('dbo.Reservations')
      AND name = 'EmployeeID'
      AND is_nullable = 0
)
BEGIN
    ALTER TABLE dbo.Reservations ALTER COLUMN EmployeeID int NULL;
END;
GO
