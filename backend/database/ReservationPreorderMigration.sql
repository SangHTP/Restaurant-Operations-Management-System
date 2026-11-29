IF OBJECT_ID(N'dbo.ReservationPreorders', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ReservationPreorders
    (
        ReservationID int NOT NULL
            CONSTRAINT PK_ReservationPreorders PRIMARY KEY
            CONSTRAINT FK_ReservationPreorders_Reservations
                REFERENCES dbo.Reservations(ReservationID) ON DELETE CASCADE,
        OrderID int NULL
            CONSTRAINT FK_ReservationPreorders_Orders
                REFERENCES dbo.Orders(OrderID),
        CreatedAt datetime NOT NULL
            CONSTRAINT DF_ReservationPreorders_CreatedAt DEFAULT (GETDATE())
    );
END;
GO

IF OBJECT_ID(N'dbo.ReservationPreorderItems', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ReservationPreorderItems
    (
        ReservationPreorderItemID int IDENTITY(1,1) NOT NULL
            CONSTRAINT PK_ReservationPreorderItems PRIMARY KEY,
        ReservationID int NOT NULL
            CONSTRAINT FK_ReservationPreorderItems_Preorders
                REFERENCES dbo.ReservationPreorders(ReservationID) ON DELETE CASCADE,
        MenuItemID int NOT NULL
            CONSTRAINT FK_ReservationPreorderItems_MenuItems
                REFERENCES dbo.MenuItems(MenuItemID),
        Quantity int NOT NULL
            CONSTRAINT CK_ReservationPreorderItems_Quantity CHECK (Quantity BETWEEN 1 AND 1000),
        UnitPrice decimal(18,0) NOT NULL,
        Note nvarchar(255) NULL
    );

    CREATE INDEX IX_ReservationPreorderItems_ReservationID
        ON dbo.ReservationPreorderItems(ReservationID);
END;
GO
