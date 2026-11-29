using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace RestaurantAPI.Models;

[Table("Employees")]
public class Employee
{
    [Key]
    public int EmployeeID { get; set; }

    public int? AccountID { get; set; }

    [ForeignKey("AccountID")]
    public Account? Account { get; set; }

    public int RoleID { get; set; }

    [ForeignKey("RoleID")]
    public Role? Role { get; set; }

    [Required]
    [StringLength(100)]
    public string FullName { get; set; } = string.Empty;

    [Required]
    [StringLength(15)]
    public string Phone { get; set; } = string.Empty;

    [StringLength(100)]
    public string? Email { get; set; }

    [StringLength(100)]
    public string? Position { get; set; }

    public bool IsActive { get; set; } = true;

    public DateTime CreatedAt { get; set; } = DateTime.Now;

    public int? DepartmentID { get; set; }

    public bool IsActive { get; set; } = true;

    [ForeignKey("DepartmentID")]
    public Department? Department { get; set; }

    // Navigation
    public ICollection<FeedbackReply> FeedbackReplies { get; set; } = new List<FeedbackReply>();
}
