using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using backend.Models;

namespace RestaurantAPI.Models;

[Table("ReservationPreorders")]
public sealed class ReservationPreorder
{
    [Key]
    public int ReservationID { get; set; }

    [ForeignKey(nameof(ReservationID))]
    public Reservation? Reservation { get; set; }

    public int? OrderID { get; set; }

    [ForeignKey(nameof(OrderID))]
    public Order? Order { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.Now;

    public ICollection<ReservationPreorderItem> Items { get; set; } = new List<ReservationPreorderItem>();
}

[Table("ReservationPreorderItems")]
public sealed class ReservationPreorderItem
{
    [Key]
    public int ReservationPreorderItemID { get; set; }

    public int ReservationID { get; set; }

    [ForeignKey(nameof(ReservationID))]
    public ReservationPreorder? Preorder { get; set; }

    public int MenuItemID { get; set; }

    [ForeignKey(nameof(MenuItemID))]
    public MenuItem? MenuItem { get; set; }

    [Range(1, 1000)]
    public int Quantity { get; set; }

    [Column(TypeName = "decimal(18,0)")]
    public decimal UnitPrice { get; set; }

    [StringLength(255)]
    public string? Note { get; set; }
}
