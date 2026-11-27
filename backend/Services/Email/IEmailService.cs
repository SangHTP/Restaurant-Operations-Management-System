namespace backend.Services.Email
{
    public interface IEmailService
    {
        Task SendRegisterOtpEmailAsync(string toEmail, string fullName, string otpCode);
        Task SendForgotPasswordOtpEmailAsync(string toEmail, string fullName, string otpCode);
    }
}
