const nodemailer = require("nodemailer");

let smtp;
const smtpTransport = () => {
  if (!smtp) {
    smtp = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: process.env.email, pass: process.env.password },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return smtp;
};

// Sends through Brevo when BREVO_API_KEY is set, otherwise Gmail SMTP.
// With neither configured (local development only) the code is printed to the console.
const send = async ({ to, subject, html, devText }) => {
  const fromName = process.env.MAIL_FROM_NAME || "MSO TECH";

  if (process.env.BREVO_API_KEY) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { name: fromName, email: process.env.email },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
    });
    if (!response.ok) throw new Error(`Brevo ${response.status}: ${await response.text()}`);
    return true;
  }

  if (process.env.email && process.env.password) {
    await smtpTransport().sendMail({
      from: `"${fromName}" <${process.env.email}>`,
      to,
      subject,
      html,
    });
    return true;
  }

  if (process.env.NODE_ENV !== "production") {
    console.log(`[email not configured] to=${to} | ${subject} | ${devText}`);
    return true;
  }
  throw new Error("No email provider is configured");
};

const PURPOSE_COPY = {
  verify: { subject: "Verify your email", line: "Use this code to verify your email address." },
  reset: { subject: "Reset your password", line: "Use this code to reset your password." },
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const sendOtpEmail = async (to, code, name, purpose = "verify") => {
  const copy = PURPOSE_COPY[purpose] || PURPOSE_COPY.verify;
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#f6f6f4;padding:24px">
    <div style="max-width:440px;margin:auto;background:#fff;border-radius:16px;padding:28px">
      <h2 style="margin:0 0 8px;color:#111">${escapeHtml(copy.subject)}</h2>
      <p style="color:#444;margin:0 0 20px">Hi ${escapeHtml(name || "there")}, ${copy.line}</p>
      <div style="font-size:34px;letter-spacing:8px;font-weight:700;text-align:center;color:#111;background:#f1f1ee;border-radius:12px;padding:16px 0">${code}</div>
      <p style="color:#666;font-size:13px;margin:20px 0 0">The code expires in 10 minutes. If you did not ask for it, you can ignore this email.</p>
    </div>
  </div>`;
  return send({ to, subject: `${copy.subject} - MSO TECH`, html, devText: `code ${code}` });
};

// A plain notice (offers, approvals). Text is escaped, and callers decide what to do on failure.
const sendNoticeEmail = async (to, subject, body, name) => {
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#f6f6f4;padding:24px">
    <div style="max-width:440px;margin:auto;background:#fff;border-radius:16px;padding:28px">
      <h2 style="margin:0 0 8px;color:#111">${escapeHtml(subject)}</h2>
      <p style="color:#444;margin:0 0 20px">Hi ${escapeHtml(name || "there")},</p>
      <p style="color:#444;line-height:1.5">${escapeHtml(body)}</p>
    </div>
  </div>`;
  return send({ to, subject: `${subject} - MSO TECH`, html, devText: subject });
};

module.exports = { sendOtpEmail, sendNoticeEmail };
