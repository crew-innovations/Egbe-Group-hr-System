import nodemailer from 'nodemailer';
import { getSettings } from './settings.js';

let transporter;
let transporterKey = '';

function envSmtp() {
  return {
    host: String(process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true'
      || Number(process.env.SMTP_PORT || 587) === 465,
    user: String(process.env.SMTP_USER || '').trim(),
    pass: String(process.env.SMTP_PASS || ''),
    from: String(process.env.MAIL_FROM || process.env.SMTP_USER || '').trim(),
  };
}

export async function resolveSmtpConfig() {
  const settings = await getSettings().catch(() => ({}));
  const env = envSmtp();
  const host = String(settings.smtpHost || env.host || '').trim();
  const user = String(settings.smtpUser || env.user || '').trim();
  const pass = String(settings.smtpPass || env.pass || '');
  const port = Number(settings.smtpPort || env.port || 587);
  const secureRaw = settings.smtpSecure;
  const secure = secureRaw === true || String(secureRaw || '').toLowerCase() === 'true' || port === 465
    || (secureRaw == null && env.secure);
  const from = String(settings.mailFrom || env.from || user || '').trim();
  return { host, port, secure: Boolean(secure), user, pass, from };
}

export async function smtpConfiguredAsync() {
  const cfg = await resolveSmtpConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export function mailReady() {
  // Sync check for env-only callers; prefer smtpConfiguredAsync where possible.
  const env = envSmtp();
  return Boolean(env.host && env.user && env.pass);
}

export function resetMailTransporter() {
  transporter = null;
  transporterKey = '';
}

async function getTransporter() {
  const cfg = await resolveSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) return null;
  const key = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass}|${cfg.from}`;
  if (!transporter || transporterKey !== key) {
    transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
    });
    transporterKey = key;
  }
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  if (!to) throw new Error('Missing email recipient.');
  const cfg = await resolveSmtpConfig();
  const mailer = await getTransporter();
  if (!mailer) {
    throw new Error('Email is not configured. Open Settings and enter SMTP host, user, and password.');
  }
  await mailer.sendMail({
    from: cfg.from || cfg.user,
    to,
    subject,
    text: text || '',
    html: html || undefined,
  });
  return { ok: true };
}

export async function sendMailSafe(options) {
  try {
    if (!(await smtpConfiguredAsync())) return { ok: false, skipped: true };
    await sendMail(options);
    return { ok: true };
  } catch (err) {
    console.error('[mail]', err.message || err);
    return { ok: false, error: err.message || String(err) };
  }
}

export async function verifySmtpConnection() {
  const mailer = await getTransporter();
  if (!mailer) {
    throw new Error('Email is not configured. Enter SMTP host, user, and password first.');
  }
  await mailer.verify();
  return { ok: true };
}
