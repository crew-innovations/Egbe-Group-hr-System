import nodemailer from 'nodemailer';

let transporter;

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  if (!smtpConfigured()) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

export function mailReady() {
  return smtpConfigured();
}

export async function sendMail({ to, subject, text, html }) {
  if (!to) throw new Error('Missing email recipient.');
  const mailer = getTransporter();
  if (!mailer) {
    throw new Error('Email is not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS (and MAIL_FROM) in server .env.');
  }
  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  await mailer.sendMail({
    from,
    to,
    subject,
    text: text || '',
    html: html || undefined,
  });
  return { ok: true };
}

export async function sendMailSafe(options) {
  try {
    if (!smtpConfigured()) return { ok: false, skipped: true };
    await sendMail(options);
    return { ok: true };
  } catch (err) {
    console.error('[mail]', err.message || err);
    return { ok: false, error: err.message || String(err) };
  }
}
