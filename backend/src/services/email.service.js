import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { validateEmailConfig } from "../config/email.js";
import { buildVerificationEmail } from "../templates/email-verification.js";
import { buildPasswordResetEmail } from "../templates/password-reset.js";

function sanitizeSmtpErrorCategory(error) {
  const code = error?.code || "";
  if (code === "ECONNREFUSED") return "SMTP_CONNECTION_REFUSED";
  if (code === "ETIMEDOUT" || code === "ESOCKET") return "SMTP_TIMEOUT";
  if (code === "EAUTH") return "SMTP_AUTH_FAILED";
  const responseCode = Number(error?.responseCode || 0);
  if (responseCode >= 500) return "SMTP_PERMANENT_FAILURE";
  if (responseCode >= 400) return "SMTP_TEMPORARY_FAILURE";
  return "SMTP_DELIVERY_FAILED";
}

function sanitizeBrevoHttpErrorCategory(status) {
  if (status === 401 || status === 403) return "BREVO_AUTH_FAILED";
  if (status === 402) return "BREVO_QUOTA_EXCEEDED";
  if (status === 429) return "BREVO_RATE_LIMITED";
  if (status >= 400 && status < 500) return "BREVO_INVALID_REQUEST";
  if (status >= 500) return "BREVO_SERVER_ERROR";
  return "BREVO_DELIVERY_FAILED";
}

function createSmtpTransport(emailConfig) {
  if (!emailConfig.smtpHost) {
    return null;
  }

  const transportOptions = {
    host: emailConfig.smtpHost,
    port: emailConfig.smtpPort,
    secure: emailConfig.smtpSecure,
    connectionTimeout: emailConfig.connectionTimeoutMs,
    greetingTimeout: emailConfig.greetingTimeoutMs,
    socketTimeout: emailConfig.socketTimeoutMs,
    tls: {
      rejectUnauthorized: true
    }
  };

  if (emailConfig.nodeEnv === "production" && !emailConfig.smtpSecure) {
    transportOptions.requireTLS = true;
  }

  if (emailConfig.smtpUser || emailConfig.smtpPass) {
    transportOptions.auth = {
      user: emailConfig.smtpUser,
      pass: emailConfig.smtpPass
    };
  }

  return nodemailer.createTransport(transportOptions);
}

export function createEmailService({
  emailConfig = validateEmailConfig(),
  transport = null,
  fetchFn = typeof fetch === "function" ? fetch : null
} = {}) {
  const useBrevo = !transport && emailConfig.emailProvider === "brevo";
  const activeTransport = !useBrevo ? transport || createSmtpTransport(emailConfig) : null;
  const smtpFromAddress = !useBrevo
    ? `"${(emailConfig.smtpFromName || "Personal Expense Tracker").replace(/"/g, "")}" <${emailConfig.smtpFromEmail}>`
    : "";

  async function sendViaBrevo({ toEmail, toName, subject, text, html, category }) {
    const correlationId = crypto.randomUUID();
    if (!fetchFn) {
      console.error(`[Email] ${category} failed (${correlationId}): BREVO_FETCH_UNAVAILABLE`);
      return { delivered: false, errorCode: "BREVO_FETCH_UNAVAILABLE", correlationId };
    }

    const controller = new AbortController();
    const timeoutMs = emailConfig.requestTimeoutMs || 10000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(emailConfig.brevoApiUrl, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "api-key": emailConfig.brevoApiKey
        },
        body: JSON.stringify({
          sender: {
            name: emailConfig.brevoFromName,
            email: emailConfig.brevoFromEmail
          },
          to: [
            {
              email: toEmail,
              ...(toName ? { name: toName } : {})
            }
          ],
          subject,
          htmlContent: html,
          textContent: text
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorCode = sanitizeBrevoHttpErrorCategory(response.status);
        console.error(`[Email] ${category} failed (${correlationId}): ${errorCode}`);
        return { delivered: false, errorCode, correlationId };
      }

      let body = null;
      try {
        body = await response.json();
      } catch {
        console.error(`[Email] ${category} failed (${correlationId}): BREVO_INVALID_RESPONSE`);
        return { delivered: false, errorCode: "BREVO_INVALID_RESPONSE", correlationId };
      }

      if (!body || typeof body.messageId !== "string" || !body.messageId.trim()) {
        console.error(`[Email] ${category} failed (${correlationId}): BREVO_INVALID_RESPONSE`);
        return { delivered: false, errorCode: "BREVO_INVALID_RESPONSE", correlationId };
      }

      console.info(`[Email] ${category} accepted by Brevo (${correlationId})`);
      return {
        delivered: true,
        messageId: body.messageId,
        correlationId
      };
    } catch (error) {
      const errorCode =
        error?.name === "AbortError" ? "BREVO_TIMEOUT" : "BREVO_NETWORK_ERROR";
      console.error(`[Email] ${category} failed (${correlationId}): ${errorCode}`);
      return { delivered: false, errorCode, correlationId };
    } finally {
      clearTimeout(timer);
    }
  }

  async function sendViaSmtp({ toEmail, subject, text, html, category }) {
    const correlationId = crypto.randomUUID();
    if (!activeTransport) {
      console.warn(
        `[Email] ${category} skipped (${correlationId}): SMTP transport is not configured.`
      );
      return { delivered: false, errorCode: "SMTP_NOT_CONFIGURED", correlationId };
    }

    try {
      const info = await activeTransport.sendMail({
        from: smtpFromAddress,
        to: toEmail,
        subject,
        text,
        html
      });
      console.info(`[Email] ${category} accepted by SMTP (${correlationId})`);
      return {
        delivered: true,
        messageId: info?.messageId || null,
        correlationId
      };
    } catch (error) {
      const errorCode = sanitizeSmtpErrorCategory(error);
      console.error(`[Email] ${category} failed (${correlationId}): ${errorCode}`);
      return { delivered: false, errorCode, correlationId };
    }
  }

  async function sendMailSafely(params) {
    if (useBrevo) {
      return sendViaBrevo(params);
    }
    return sendViaSmtp(params);
  }

  async function sendVerificationEmail({ toEmail, fullName, verificationUrl, expiresInHours = 24 }) {
    const template = buildVerificationEmail({ fullName, verificationUrl, expiresInHours });
    return sendMailSafely({
      toEmail,
      toName: fullName,
      subject: template.subject,
      text: template.text,
      html: template.html,
      category: "EMAIL_VERIFICATION"
    });
  }

  async function sendPasswordResetEmail({ toEmail, fullName, resetUrl, expiresInMinutes = 30 }) {
    const template = buildPasswordResetEmail({ fullName, resetUrl, expiresInMinutes });
    return sendMailSafely({
      toEmail,
      toName: fullName,
      subject: template.subject,
      text: template.text,
      html: template.html,
      category: "PASSWORD_RESET"
    });
  }

  return {
    sendVerificationEmail,
    sendPasswordResetEmail
  };
}
