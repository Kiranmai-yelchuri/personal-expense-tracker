function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildPasswordResetEmail({ fullName, resetUrl, expiresInMinutes = 30 }) {
  const safeName = escapeHtml(fullName || "there");
  const safeUrl = escapeHtml(resetUrl);
  const plainName = String(fullName || "there").replace(/[\r\n]+/g, " ").trim();

  const subject = "Reset your Personal Expense Tracker password";

  const text = [
    `Hello ${plainName},`,
    "",
    "We received a request to reset the password for your Personal Expense Tracker account.",
    "Open the link below to choose a new password:",
    "",
    resetUrl,
    "",
    `This password reset link will expire in ${expiresInMinutes} minutes and can only be used once.`,
    "Your current password remains unchanged unless you complete the password reset.",
    "",
    "If you did not request a password reset, you can safely ignore this email."
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${subject}</title></head>
<body style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b; max-width: 600px; margin: 0 auto; padding: 24px;">
  <h2 style="color: #0f172a; margin-bottom: 16px;">Personal Expense Tracker</h2>
  <p>Hello ${safeName},</p>
  <p>We received a request to reset the password for your <strong>Personal Expense Tracker</strong> account.</p>
  <p style="margin: 24px 0;">
    <a href="${safeUrl}" style="background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 6px; display: inline-block; font-weight: 600;">Reset Password</a>
  </p>
  <p>If the button above does not work, copy and paste this link into your browser:</p>
  <p style="word-break: break-all; color: #334155; font-size: 14px;">${safeUrl}</p>
  <p style="font-size: 14px; color: #475569;">This reset link expires in <strong>${expiresInMinutes} minutes</strong> and can only be used once. Your existing password remains unchanged until you complete the reset.</p>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="font-size: 13px; color: #64748b;">If you did not request a password reset, you can safely ignore this email.</p>
</body>
</html>`;

  return { subject, text, html };
}
