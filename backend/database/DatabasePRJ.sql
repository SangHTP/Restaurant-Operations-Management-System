CREATE DATABASE [RestaurantDB_Final];
GO

USE [RestaurantDB_Final];
GO

-- ============================================================
-- 1. Bảng Khu vực (Areas) - Có IsDeleted (Soft Delete)
-- ============================================================
CREATE TABLE [dbo].[Areas](
	[AreaID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[AreaName] [nvarchar](100) NOT NULL,
	[Description] [nvarchar](255) NULL,
	[IsDeleted] [bit] NOT NULL DEFAULT ((0))
);
GO

-- ============================================================
-- 2. Bảng Danh mục món ăn (Categories)
-- ============================================================
CREATE TABLE [dbo].[Categories](
	[CategoryID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[CategoryName] [nvarchar](100) NOT NULL UNIQUE
);
GO

-- ============================================================
-- 3. Bảng Phòng ban (Departments)
-- ============================================================
CREATE TABLE [dbo].[Departments](
	[DepartmentID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[DepartmentName] [nvarchar](100) NOT NULL UNIQUE,
	[Description] [nvarchar](255) NULL
);
GO

-- ============================================================
-- 4. Bảng Khuyến mãi (Promotions) - Đã thêm cột Count
-- ============================================================
CREATE TABLE [dbo].[Promotions](
	[PromotionID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[Code] [varchar](50) NOT NULL UNIQUE,
	[PromotionName] [nvarchar](150) NULL,
	[DiscountType] [varchar](20) NOT NULL CHECK (DiscountType IN ('Amount', 'Percent')),
	[DiscountValue] [decimal](18, 0) NOT NULL,
	[MinOrderValue] [decimal](18, 0) DEFAULT ((0)),
	[Count] [int] DEFAULT ((0)),
	[StartDate] [datetime] NOT NULL,
	[EndDate] [datetime] NOT NULL,
	[IsActive] [bit] DEFAULT ((1))
);
GO

-- ============================================================
-- 5. Bảng Vai trò hệ thống (Roles)
-- ============================================================
CREATE TABLE [dbo].[Roles](
	[RoleID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[RoleName] [nvarchar](50) NOT NULL UNIQUE,
	[Description] [nvarchar](255) NULL
);
GO

-- ============================================================
-- 6. Bảng Ca làm việc (Shifts)
-- ============================================================
CREATE TABLE [dbo].[Shifts](
	[ShiftID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[ShiftName] [nvarchar](50) NOT NULL,
	[StartTime] [time](7) NOT NULL,
	[EndTime] [time](7) NOT NULL
);
GO

-- ============================================================
-- 7. Bảng Tài khoản xác thực chung (Accounts)
-- Tạo trước để Employees và Customers cùng liên kết
-- ============================================================
CREATE TABLE [dbo].[Accounts](
	[AccountID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[Username] [varchar](50) NOT NULL UNIQUE,
	[PasswordHash] [varchar](255) NOT NULL,
	[AccountType] [varchar](20) NOT NULL DEFAULT ('Employee') CHECK (AccountType IN ('Employee', 'Customer')),
	[IsActive] [bit] NOT NULL DEFAULT ((1)),
	[CreatedAt] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 8. Bảng Khách hàng (Customers) - Liên kết AccountID
-- ============================================================
CREATE TABLE [dbo].[Customers](
	[CustomerID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[AccountID] [int] NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Accounts]([AccountID]) ON DELETE SET NULL,
	[FullName] [nvarchar](100) NOT NULL,
	[Phone] [varchar](15) NOT NULL UNIQUE,
	[Email] [varchar](100) NULL UNIQUE,
	[RewardPoints] [int] DEFAULT ((0)),
	[CreatedAt] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 9. Bảng Nhân viên (Employees) - Đã lưu AccountID
-- ============================================================
CREATE TABLE [dbo].[Employees](
    [EmployeeID]   [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
    [AccountID]    [int] NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Accounts]([AccountID]) ON DELETE SET NULL,
    [RoleID]       [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Roles]([RoleID]),
    [DepartmentID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Departments]([DepartmentID]),
    [FullName]     [nvarchar](100) NOT NULL,
    [Phone]        [varchar](15) NOT NULL UNIQUE,
    [Email]        [varchar](100) NULL UNIQUE,
    [Position]     [nvarchar](100) NULL,
    [IsActive]     [bit] NOT NULL DEFAULT ((1)),
    [CreatedAt]    [datetime] NULL DEFAULT (getdate())
);
GO

-- ============================================================
-- 10. Bảng Bàn ăn (Tables) - Status Tiếng Anh & IsDeleted
-- ============================================================
CREATE TABLE [dbo].[Tables](
	[TableID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[AreaID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Areas] ([AreaID]),
	[TableName] [nvarchar](50) NOT NULL,
	[Capacity] [int] NOT NULL CHECK ([Capacity] > (0)),
	[Status] [nvarchar](50) DEFAULT ('Available') CHECK ([Status] IN ('Available', 'Occupied', 'Reserved', 'Merged')),
	[IsDeleted] [bit] NOT NULL DEFAULT ((0))
);
GO

-- ============================================================
-- 11. Bảng Nhật ký hoạt động (ActionLogs)
-- ============================================================
CREATE TABLE [dbo].[ActionLogs](
	[LogID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[ActionType] [varchar](50) NOT NULL,
	[ReferenceTable] [varchar](50) NOT NULL,
	[ReferenceID] [int] NOT NULL,
	[Description] [nvarchar](500) NULL,
	[CreatedAt] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 12. Bảng Phân công ca làm việc (Assignments)
-- ============================================================
CREATE TABLE [dbo].[Assignments](
	[AssignmentID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[AreaID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Areas] ([AreaID]),
	[ShiftID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Shifts] ([ShiftID]),
	[ShiftDate] [date] NOT NULL
);
GO

-- ============================================================
-- 13. Bảng Món ăn / Đồ uống (MenuItems)
-- ============================================================
CREATE TABLE [dbo].[MenuItems](
	[MenuItemID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[CategoryID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Categories] ([CategoryID]),
	[ItemName] [nvarchar](150) NOT NULL,
	[Price] [decimal](18, 0) NOT NULL CHECK ([Price] >= (0)),
	[Description] [nvarchar](500) NULL,
	[ImageUrl] [varchar](255) NULL,
	[IsActive] [bit] DEFAULT ((1))
);
GO

-- ============================================================
-- 14. Bảng Tồn kho theo ngày (DailyInventories)
-- ============================================================
CREATE TABLE [dbo].[DailyInventories](
	[InventoryID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[MenuItemID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[MenuItems] ([MenuItemID]),
	[Date] [date] NOT NULL,
	[InitialQuantity] [int] NOT NULL CHECK ([InitialQuantity] >= (0)),
	[RemainingQuantity] [int] NOT NULL CHECK ([RemainingQuantity] >= (0)),
	UNIQUE ([MenuItemID], [Date])
);
GO

-- ============================================================
-- 15. Bảng Đặt bàn trước (Reservations) - Status Tiếng Anh
-- Tạo trước Orders để đơn hàng có thể tham chiếu
-- ============================================================
CREATE TABLE [dbo].[Reservations](
	[ReservationID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[TableID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Tables] ([TableID]),
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[CustomerID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Customers] ([CustomerID]),
	[CustomerName] [nvarchar](100) NOT NULL,
	[CustomerPhone] [varchar](15) NOT NULL,
	[ReservationTime] [datetime] NOT NULL,
	[NumberOfGuests] [int] NOT NULL CHECK ([NumberOfGuests] > (0)),
	[Status] [nvarchar](50) DEFAULT ('Pending') CHECK ([Status] IN ('Pending', 'Confirmed', 'Arrived', 'Cancelled')),
	[CreatedAt] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 16. Bảng Đơn gọi món (Orders) - Đã thêm CustomerID & ReservationID
-- ============================================================
CREATE TABLE [dbo].[Orders](
	[OrderID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[CustomerID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Customers] ([CustomerID]), -- Khách theo dõi món & Tích điểm
	[ReservationID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Reservations] ([ReservationID]), -- Nối với bàn đặt trước
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[OrderTime] [datetime] DEFAULT (getdate()),
	[Status] [nvarchar](50) DEFAULT ('Serving') CHECK ([Status] IN (
		'Pending',
		'Serving',
		'Completed',
		'Cancelled'
	))
);
GO

-- ============================================================
-- 17. Bảng Chi tiết gọi món (OrderDetails) - Status Tiếng Anh
-- ============================================================
CREATE TABLE [dbo].[OrderDetails](
	[OrderDetailID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[OrderID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Orders] ([OrderID]),
	[MenuItemID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[MenuItems] ([MenuItemID]),
	[Quantity] [int] NOT NULL CHECK ([Quantity] > (0)),
	[UnitPrice] [decimal](18, 0) NOT NULL,
	[Note] [nvarchar](255) NULL,
	[Status] [nvarchar](50) DEFAULT ('Pending') CHECK ([Status] IN (
		'Pending',
		'Cooking',
		'Ready',
		'Served',
		'Cancelled'
	)),
	[OrderTime] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 18. Bảng Bàn theo đơn (OrderTables)
-- ============================================================
CREATE TABLE [dbo].[OrderTables](
	[OrderID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Orders] ([OrderID]),
	[TableID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Tables] ([TableID]),
	PRIMARY KEY ([OrderID], [TableID])
);
GO

-- ============================================================
-- 19. Bảng Hóa đơn thanh toán (Bills)
-- ============================================================
CREATE TABLE [dbo].[Bills](
	[BillID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[OrderID] [int] NOT NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Orders] ([OrderID]),
	[PromotionID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Promotions] ([PromotionID]),
	[SubTotal] [decimal](18, 0) NOT NULL,
	[DiscountAmount] [decimal](18, 0) DEFAULT ((0)),
	[TaxAmount] [decimal](18, 0) DEFAULT ((0)),
	[FinalAmount] [decimal](18, 0) NOT NULL,
	[CreatedBy] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[CreatedAt] [datetime] DEFAULT (getdate())
);
GO

-- ============================================================
-- 20. Bảng Giao dịch thanh toán (Payments) - Status Tiếng Anh
-- ============================================================
CREATE TABLE [dbo].[Payments](
	[PaymentID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[BillID] [int] NOT NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Bills] ([BillID]),
	[PaymentMethod] [nvarchar](50) NOT NULL,
	[TransactionNo] [varchar](100) NULL,
	[AmountPaid] [decimal](18, 0) NOT NULL,
	[PaymentTime] [datetime] DEFAULT (getdate()),
	[Status] [nvarchar](50) DEFAULT ('Processing') CHECK ([Status] IN ('Processing', 'Success', 'Failed'))
);
GO

-- ============================================================
-- 21. Bảng Đánh giá Đặt bàn (ReservationFeedbacks)
-- ============================================================
CREATE TABLE [dbo].[ReservationFeedbacks](
	[ReservationFeedbackID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[ReservationID] [int] NOT NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Reservations]([ReservationID]) ON DELETE CASCADE,
	[CustomerID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Customers]([CustomerID]),
	[Rating] [tinyint] NOT NULL CHECK ([Rating] BETWEEN 1 AND 5),
	[Content] [nvarchar](1000) NULL,
	[CreatedAt] [datetime] NOT NULL DEFAULT (getdate())
);
GO

-- ============================================================
-- 22. Bảng Đánh giá & Phản hồi Hóa đơn (Feedbacks)
-- ============================================================
CREATE TABLE [dbo].[Feedbacks](
	[FeedbackID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[BillID] [int] NOT NULL UNIQUE FOREIGN KEY REFERENCES [dbo].[Bills] ([BillID]),
	[CustomerID] [int] NULL FOREIGN KEY REFERENCES [dbo].[Customers] ([CustomerID]),
	[CustomerName] [nvarchar](100) NULL,
	[CustomerPhone] [varchar](15) NULL,
	[Rating] [tinyint] NOT NULL CHECK ([Rating] >= (1) AND [Rating] <= (5)),
	[Content] [nvarchar](1000) NULL,
	[CreatedAt] [datetime] DEFAULT (getdate()),
	[IsHidden] [bit] NOT NULL DEFAULT (0),
	[HiddenReason] [nvarchar](200) NULL
);
GO

-- ============================================================
-- 23. Bảng Phản hồi của Quán đối với Feedback (FeedbackReplies)
-- ============================================================
CREATE TABLE [dbo].[FeedbackReplies](
	[ReplyID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[FeedbackID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Feedbacks]([FeedbackID]) ON DELETE CASCADE,
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees]([EmployeeID]),
	[ReplyContent] [nvarchar](2000) NOT NULL,
	[CreatedAt] [datetime] NOT NULL DEFAULT (getdate())
);
GO

-- ============================================================
-- 24. Bảng Đăng ký lịch rảnh (WorkAvailabilities)
-- ============================================================
CREATE TABLE [dbo].[WorkAvailabilities](
	[AvailabilityID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[EmployeeID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Employees] ([EmployeeID]),
	[ShiftID] [int] NOT NULL FOREIGN KEY REFERENCES [dbo].[Shifts] ([ShiftID]),
	[AvailableDate] [date] NOT NULL,
	[Status] [nvarchar](20) DEFAULT ('Pending')
);
GO

-- ============================================================
-- 25. Bảng Banner quảng cáo (Banners)
-- ============================================================
CREATE TABLE [dbo].[Banners](
	[BannerID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[Title] [nvarchar](200) NOT NULL,
	[Subtitle] [nvarchar](500) NULL,
	[ImageUrl] [varchar](500) NULL,
	[LinkUrl] [varchar](255) NULL,
	[DisplayOrder] [int] NOT NULL DEFAULT (0),
	[IsActive] [bit] NOT NULL DEFAULT (1),
	[CreatedAt] [datetime] NOT NULL DEFAULT (getdate()),
	[UpdatedAt] [datetime] NULL
);
GO

-- ============================================================
-- 26. Bảng Tin tức / Sự kiện (News)
-- ============================================================
CREATE TABLE [dbo].[News](
	[NewsID] [int] IDENTITY(1,1) NOT NULL PRIMARY KEY,
	[Title] [nvarchar](300) NOT NULL,
	[Summary] [nvarchar](500) NULL,
	[Content] [nvarchar](MAX) NULL,
	[ThumbnailUrl] [varchar](500) NULL,
	[Category] [nvarchar](100) NULL,
	[Author] [nvarchar](100) NULL,
	[IsPublished] [bit] NOT NULL DEFAULT (0),
	[IsFeatured] [bit] NOT NULL DEFAULT (0),
	[ViewCount] [int] NOT NULL DEFAULT (0),
	[CreatedAt] [datetime] NOT NULL DEFAULT (getdate()),
	[UpdatedAt] [datetime] NULL,
	[PublishedAt] [datetime] NULL
);
GO

-- ============================================================
-- 27. Trigger tự động trừ tồn kho khi gọi món
-- ============================================================
CREATE TRIGGER [dbo].[TRG_Deduct_Inventory]
ON [dbo].[OrderDetails]
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);

    UPDATE INV
    SET INV.RemainingQuantity = INV.RemainingQuantity - I.Quantity
    FROM [dbo].[DailyInventories] INV
    INNER JOIN inserted I ON INV.MenuItemID = I.MenuItemID
    WHERE INV.[Date] = @Today;
END;
GO