function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildVerificationEmail({ fullName, verificationUrl, expiresInHours = 24 }) {
  const safeName = escapeHtml(fullName || "there");
  const safeUrl = escapeHtml(verificationUrl);
  const plainName = String(fullName || "there").replace(/[\r\n]+/g, " ").trim();

  const subject = "Verify your Personal Expense Tracker account";

  const text = [
    `Hello ${plainName},`,
    "",
    "Thank you for registering for Personal Expense Tracker.",
    "To verify your email address and activate sign-in for your account, open the link below:",
    "",
    verificationUrl,
    "",
    `This verification link will expire in ${expiresInHours} hours and can only be used once.`,
    "",
    "If you did not create a Personal Expense Tracker account, you can safely ignore this email."
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${subject}</title></head>
<body style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b; max-width: 600px; margin: 0 auto; padding: 24px;">
  <h2 style="color: #0f172a; margin-bottom: 16px;">Personal Expense Tracker</h2>
  <p>Hello ${safeName},</p>
  <p>Thank you for registering for <strong>Personal Expense Tracker</strong>. Email verification is required before you can sign in to your account.</p>
  <p style="margin: 24px 0;">
    <a href="${safeUrl}" style="background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 6px; display: inline-block; font-weight: 600;">Verify Email Address</a>
  </p>
  <p>If the button above does not work, copy and paste this link into your browser:</p>
  <p style="word-break: break-all; color: #334155; font-size: 14px;">${safeUrl}</p>
  <p style="font-size: 14px; color: #475569;">This verification link expires in <strong>${expiresInHours} hours</strong> and can only be used once.</p>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
  <p style="font-size: 13px; color: #64748b;">If you did not register for Personal Expense Tracker, you can safely ignore this email.</p>
</body>
</html>`;

  return { subject, text, html };
}
