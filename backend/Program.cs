using backend.src.Services.Employee;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;

var builder = WebApplication.CreateBuilder(args);

// 1. LẤY CONNECTION STRING ĐỒNG BỘ
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
                    ?? builder.Configuration.GetConnectionString("RestaurantDb")
                    ?? throw new InvalidOperationException("Chưa cấu hình ConnectionString!");

// 2. ĐĂNG KÝ CẢ 2 DBCONTEXT
builder.Services.AddDbContext<RestaurantAPI.Data.AppDbContext>(options =>
    options.UseSqlServer(connectionString));

builder.Services.AddDbContext<backend.database.AppDbContext>(options =>
    options.UseSqlServer(connectionString));

// 3. CONTROLLERS & SWAGGER & CACHE / EMAIL
builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<backend.Services.Email.IEmailService, backend.Services.Email.EmailService>();

// 4. MODULE EMPLOYEE & AUTH
builder.Services.AddEmployeeApi(builder.Configuration);

// 5. CORS MỞ RỘNG (HỖ TRỢ MỌI CỔNG 5173, 5174, 3000...)
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.SetIsOriginAllowed(origin => new Uri(origin).Host == "localhost" || new Uri(origin).Host == "127.0.0.1")
              .AllowAnyMethod()
              .AllowAnyHeader()
              .AllowCredentials();
    });
});

var app = builder.Build();

// 6. TỰ ĐỘNG ĐỒNG BỘ MẬT KHẨU "123456" CHO TẤT CẢ TÀI KHOẢN (TRÁNH LỖI 401)
try
{
    await using var conn = new SqlConnection(connectionString);
    await conn.OpenAsync();
    var realHash = EmployeeApiExtensions.HashPassword("123456");
    await using var cmd = new SqlCommand(
        "UPDATE dbo.Employees SET IsActive = 1; UPDATE dbo.Accounts SET PasswordHash = @Hash, IsActive = 1;", conn);
    cmd.Parameters.AddWithValue("@Hash", realHash);
    await cmd.ExecuteNonQueryAsync();
}
catch (Exception ex)
{
    Console.WriteLine(">>> [INIT DB WARNING]: " + ex.Message);
}

// 7. MIDDLEWARES
//if (app.Environment.IsDevelopment())
//{
//    app.UseSwagger();
//    app.UseSwaggerUI();
//}

app.UseRouting();
app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.UseEmployeeApi();

app.Run();