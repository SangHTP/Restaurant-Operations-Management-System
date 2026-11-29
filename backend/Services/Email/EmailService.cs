using System.Net;
using System.Net.Mail;

namespace backend.Services.Email
{
    public class EmailService : IEmailService
    {
        private readonly IConfiguration _configuration;
        private readonly ILogger<EmailService> _logger;

        public EmailService(IConfiguration configuration, ILogger<EmailService> logger)
        {
            _configuration = configuration;
            _logger = logger;
        }

        public async Task SendRegisterOtpEmailAsync(string toEmail, string fullName, string otpCode)
        {
            var host = _configuration["SmtpSettings:Host"] ?? "smtp.gmail.com";
            var port = int.Parse(_configuration["SmtpSettings:Port"] ?? "587");
            var enableSsl = bool.Parse(_configuration["SmtpSettings:EnableSsl"] ?? "true");
            var senderEmail = _configuration["SmtpSettings:SenderEmail"] ?? "systemrestaurant123@gmail.com";
            var senderName = _configuration["SmtpSettings:SenderName"] ?? "Lumière Restaurant";
            var password = _configuration["SmtpSettings:Password"] ?? "lyoa ochv dhvd hovy";

            using var smtpClient = new SmtpClient(host, port)
            {
                Credentials = new NetworkCredential(senderEmail, password),
                EnableSsl = enableSsl
            };

            var mailMessage = new MailMessage
            {
                From = new MailAddress(senderEmail, senderName),
                Subject = "Account Registration OTP Verification - Lumière Restaurant",
                IsBodyHtml = true
            };

            mailMessage.To.Add(toEmail);

            var safeFullName = WebUtility.HtmlEncode(fullName);

            mailMessage.Body = $$"""
                <!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <style>
                        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f4f6f8; margin: 0; padding: 20px; }
                        .container { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; }
                        .header { background-color: #081126; color: #DCC8A8; text-align: center; padding: 32px 20px; }
                        .header h1 { margin: 0; font-size: 26px; font-family: Georgia, serif; letter-spacing: 1px; }
                        .header p { margin: 6px 0 0; font-size: 12px; color: #8995AD; text-transform: uppercase; letter-spacing: 2px; }
                        .content { padding: 32px 24px; text-align: center; color: #334155; }
                        .greeting { font-size: 16px; font-weight: 600; color: #081126; margin-bottom: 12px; text-align: left; }
                        .intro { font-size: 14px; color: #64748b; line-height: 1.6; text-align: left; margin-bottom: 24px; }
                        .otp-box { background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%); border: 2px dashed #DCC8A8; border-radius: 12px; padding: 20px; margin: 24px 0; text-align: center; }
                        .otp-code { font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #081126; font-family: monospace; }
                        .otp-note { font-size: 12px; color: #94a3b8; margin-top: 8px; }
                        .warning { font-size: 13px; color: #e11d48; background-color: #ffe4e6; padding: 12px; border-radius: 8px; margin-top: 20px; text-align: left; }
                        .footer { background-color: #f8fafc; text-align: center; padding: 20px; font-size: 12px; color: #94a3b8; border-top: 1px solid #f1f5f9; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1>Lumière Restaurant</h1>
                            <p>Account Registration Verification</p>
                        </div>
                        <div class="content">
                            <div class="greeting">Dear {{safeFullName}},</div>
                            <div class="intro">
                                Thank you for creating an account with <strong>Lumière Restaurant</strong>. Below is your 6-digit OTP verification code to complete your registration:
                            </div>
                            <div class="otp-box">
                                <div class="otp-code">{{otpCode}}</div>
                                <div class="otp-note">This OTP code is valid for <strong>5 minutes</strong>.</div>
                            </div>
                            <div class="warning">
                                ⚠️ <strong>Security Notice:</strong> Never share this OTP code with anyone to keep your account secure.
                            </div>
                        </div>
                        <div class="footer">
                            © 2026 Lumière Restaurant Management System. All rights reserved.
                        </div>
                    </div>
                </body>
                </html>
                """;

            await smtpClient.SendMailAsync(mailMessage);
            _logger.LogInformation("Successfully sent Registration OTP email to {Email}", toEmail);
        }

        public async Task SendForgotPasswordOtpEmailAsync(string toEmail, string fullName, string otpCode)
        {
            var host = _configuration["SmtpSettings:Host"] ?? "smtp.gmail.com";
            var port = int.Parse(_configuration["SmtpSettings:Port"] ?? "587");
            var enableSsl = bool.Parse(_configuration["SmtpSettings:EnableSsl"] ?? "true");
            var senderEmail = _configuration["SmtpSettings:SenderEmail"] ?? "systemrestaurant123@gmail.com";
            var senderName = _configuration["SmtpSettings:SenderName"] ?? "Lumière Restaurant";
            var password = _configuration["SmtpSettings:Password"] ?? "lyoa ochv dhvd hovy";

            using var smtpClient = new SmtpClient(host, port)
            {
                Credentials = new NetworkCredential(senderEmail, password),
                EnableSsl = enableSsl
            };

            var mailMessage = new MailMessage
            {
                From = new MailAddress(senderEmail, senderName),
                Subject = "Password Reset OTP Verification - Lumière Restaurant",
                IsBodyHtml = true
            };

            mailMessage.To.Add(toEmail);

            var safeFullName = WebUtility.HtmlEncode(fullName);

            mailMessage.Body = $$"""
                <!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <style>
                        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f4f6f8; margin: 0; padding: 20px; }
                        .container { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; }
                        .header { background-color: #081126; color: #DCC8A8; text-align: center; padding: 32px 20px; }
                        .header h1 { margin: 0; font-size: 26px; font-family: Georgia, serif; letter-spacing: 1px; }
                        .header p { margin: 6px 0 0; font-size: 12px; color: #8995AD; text-transform: uppercase; letter-spacing: 2px; }
                        .content { padding: 32px 24px; text-align: center; color: #334155; }
                        .greeting { font-size: 16px; font-weight: 600; color: #081126; margin-bottom: 12px; text-align: left; }
                        .intro { font-size: 14px; color: #64748b; line-height: 1.6; text-align: left; margin-bottom: 24px; }
                        .otp-box { background: linear-gradient(135deg, #fffbe0 0%, #fff3c4 100%); border: 2px dashed #d97706; border-radius: 12px; padding: 20px; margin: 24px 0; text-align: center; }
                        .otp-code { font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #78350f; font-family: monospace; }
                        .otp-note { font-size: 12px; color: #92400e; margin-top: 8px; }
                        .warning { font-size: 13px; color: #e11d48; background-color: #ffe4e6; padding: 12px; border-radius: 8px; margin-top: 20px; text-align: left; }
                        .footer { background-color: #f8fafc; text-align: center; padding: 20px; font-size: 12px; color: #94a3b8; border-top: 1px solid #f1f5f9; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1>Lumière Restaurant</h1>
                            <p>Password Reset Verification</p>
                        </div>
                        <div class="content">
                            <div class="greeting">Dear {{safeFullName}},</div>
                            <div class="intro">
                                We received a request to reset the password for your <strong>Lumière Restaurant</strong> customer account. Below is your 6-digit OTP verification code:
                            </div>
                            <div class="otp-box">
                                <div class="otp-code">{{otpCode}}</div>
                                <div class="otp-note">This OTP code is valid for <strong>5 minutes</strong>.</div>
                            </div>
                            <div class="warning">
                                ⚠️ <strong>Security Notice:</strong> If you did not request a password reset, please ignore this email or contact support immediately.
                            </div>
                        </div>
                        <div class="footer">
                            © 2026 Lumière Restaurant Management System. All rights reserved.
                        </div>
                    </div>
                </body>
                </html>
                """;

            await smtpClient.SendMailAsync(mailMessage);
            _logger.LogInformation("Successfully sent Forgot Password OTP email to {Email}", toEmail);
        }
    }
}
