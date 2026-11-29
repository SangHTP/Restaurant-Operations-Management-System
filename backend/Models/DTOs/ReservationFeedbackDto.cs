using System.ComponentModel.DataAnnotations;

namespace RestaurantAPI.Models.DTOs;

public class CustomerReservationFeedbackDto
{
    public int ReservationID { get; set; }
    public DateTime ReservationTime { get; set; }
    public int NumberOfGuests { get; set; }
    public string? Status { get; set; }
    public string? TableName { get; set; }
    public string? AreaName { get; set; }
    public int? TableID { get; set; }
    public bool CanReview { get; set; }
    public bool CanCancel { get; set; }
    public int? PreorderID { get; set; }
    public List<ReservationPreorderItemDto> PreorderItems { get; set; } = [];
    public ReservationFeedbackListDto? Feedback { get; set; }
}

public sealed class ReservationManagementDto
{
    public int ReservationID { get; set; }
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;
    public string? CustomerEmail { get; set; }
    public DateTime ReservationTime { get; set; }
    public int NumberOfGuests { get; set; }
    public int? TableID { get; set; }
    public string? TableName { get; set; }
    public string? AreaName { get; set; }
    public int? PreorderID { get; set; }
    public List<ReservationPreorderItemDto> PreorderItems { get; set; } = [];
    public string? Status { get; set; }
    public DateTime? CreatedAt { get; set; }
}

public sealed class ReservationPreorderItemRequest
{
    [Range(1, int.MaxValue)]
    public int MenuItemID { get; set; }

    [Range(1, 1000)]
    public int Quantity { get; set; }

    [StringLength(255)]
    public string? Note { get; set; }
}

public sealed class ReservationPreorderItemDto
{
    public int MenuItemID { get; set; }
    public string ItemName { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public string? Note { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateTime? CreatedAt { get; set; }
}

public sealed class ReservationTableOptionDto
{
    public int TableID { get; set; }
    public string TableName { get; set; } = string.Empty;
    public int Capacity { get; set; }
    public string AreaName { get; set; } = string.Empty;
}

public sealed class CreateCustomerReservationRequest
{
    [Range(1, 30)]
    public int NumberOfGuests { get; set; }

    public DateTime ReservationTime { get; set; }

    [Range(1, int.MaxValue)]
    public int? TableID { get; set; }

    public List<ReservationPreorderItemRequest> PreorderItems { get; set; } = [];
}

public sealed class CreateReservationRequest
{
    [Required, StringLength(100)]
    public string CustomerName { get; set; } = string.Empty;

    [Required, StringLength(15)]
    public string CustomerPhone { get; set; } = string.Empty;

    [EmailAddress, StringLength(100)]
    public string? CustomerEmail { get; set; }

    [Range(1, 30)]
    public int NumberOfGuests { get; set; }

    public DateTime ReservationTime { get; set; }

    [Range(1, int.MaxValue)]
    public int? TableID { get; set; }

    public List<ReservationPreorderItemRequest> PreorderItems { get; set; } = [];
}

public sealed class UpdateReservationStatusRequest
{
    [Required]
    public string Status { get; set; } = string.Empty;
}

public class ReservationFeedbackListDto
{
    public int ReservationFeedbackID { get; set; }
    public int ReservationID { get; set; }
    public int CustomerID { get; set; }
    public string CustomerName { get; set; } = string.Empty;
    public byte Rating { get; set; }
    public string? Content { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? AreaName { get; set; }
    public string? TableName { get; set; }
}

public class SubmitReservationFeedbackDto
{
    [Required]
    [EmailAddress]
    public string CustomerEmail { get; set; } = string.Empty;

    [Range(1, int.MaxValue)]
    public int ReservationID { get; set; }

    [Range(1, 5)]
    public byte Rating { get; set; }

    [StringLength(1000)]
    public string? Content { get; set; }
}

public class UpdateReservationFeedbackDto
{
    [Required]
    [EmailAddress]
    public string CustomerEmail { get; set; } = string.Empty;

    [Range(1, 5)]
    public byte Rating { get; set; }

    [StringLength(1000)]
    public string? Content { get; set; }
}
