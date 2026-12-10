import { query } from './db.js';

const DEFAULTS = {
  deductionCapPercent: 50,
  vatPercent: 5,
  ramadanStart: '',
  ramadanEnd: '',
  summerMiddayStart: '12:30',
  summerMiddayEnd: '15:00',
  // Docs: outdoor midday ban 15 Jun – 15 Sep (month 9 included with day cap in isSummerMidday).
  summerMonths: [6, 7, 8, 9],
  selfieRetentionDays: 90,
  otFlagHours: 2,
  dayFlagHours: 10,
  standardDayHours: 8,
  ramadanDayHours: 6,
  emiratiMinBasic: 6000,
  partTimeMinHours: 20,
  maxContractYears: 3,
  maxProbationMonths: 6,
  wpsOnTimePercent: 85,
  companyLegalName: 'EGBE TECHNICAL SERVICES',
  companyTradeName: 'EGBE GROUP',
  companyTagline: 'Workforce · Payroll · Client billing',
  companyAddress: 'Biz business Entrance 01- office # 101 Salah Al dinst -Deria Dubai\n- UAE Seven solaire building M11, office 04 Al mamzar Dubai UAE.',
  companyTrn: '104119354900003',
  companyVat: '104119354900003',
  companyPhone: '',
  companyEmail: '',
  companyWebsite: '',
  defaultSignatoryName: '',
  defaultSignatoryTitle: 'Authorised Human Resources',
  bankName: '',
  bankAccountName: '',
  bankIban: '',
  bankAccountNumber: '',
  bankSwift: '',
  invoiceWorkingDays: 26,
  publicHolidays: [],
  restWeekday: 5,
  nightOtStartHour: 21,
  // Workers must sign in by this Dubai time (HH:MM). Empty = no deadline.
  signInByTime: '',
  // Date range when the sign-in deadline applies (inclusive). Empty from/to = always when time is set.
  signInRuleFrom: '',
  signInRuleTo: '',
  // Outbound email (Settings UI). Env SMTP_* still works as fallback.
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUser: '',
  smtpPass: '',
  mailFrom: '',
};

export function publicSettings(data = {}) {
  const settings = { ...DEFAULTS, ...(data || {}) };
  const smtpPassSet = Boolean(String(settings.smtpPass || '').trim() || (
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  ));
  const smtpReady = Boolean(
    (String(settings.smtpHost || '').trim() && String(settings.smtpUser || '').trim() && String(settings.smtpPass || '').trim())
    || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
  );
  return {
    ...settings,
    smtpPass: '',
    smtpPassSet,
    smtpReady,
    smtpFromEnv: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
  };
}

export function companyFromSettings(settings = {}) {
  const data = { ...DEFAULTS, ...(settings || {}) };
  return {
    name: data.companyTradeName || DEFAULTS.companyTradeName,
    legal: data.companyLegalName || DEFAULTS.companyLegalName,
    tagline: data.companyTagline || DEFAULTS.companyTagline,
    address: data.companyAddress || DEFAULTS.companyAddress,
    trn: data.companyTrn || DEFAULTS.companyTrn,
    // Same source as TRN/address — Settings companyVat; fall back to TRN when blank.
    vat: data.companyVat || data.companyTrn || DEFAULTS.companyVat || DEFAULTS.companyTrn,
    phone: data.companyPhone || '',
    email: data.companyEmail || '',
    website: data.companyWebsite || '',
    contact: [data.companyPhone, data.companyEmail].filter(Boolean).join(' · '),
    defaultSignatoryName: data.defaultSignatoryName || '',
    defaultSignatoryTitle: data.defaultSignatoryTitle || DEFAULTS.defaultSignatoryTitle,
    bankName: data.bankName || '',
    bankAccountName: data.bankAccountName || '',
    bankIban: data.bankIban || '',
    bankAccountNumber: data.bankAccountNumber || '',
    bankSwift: data.bankSwift || '',
  };
}

export async function getSettings() {
  const found = await query(`SELECT data FROM hr_settings WHERE id = 1`);
  if (!found.rowCount) {
    await query(
      `INSERT IGNORE INTO hr_settings (id, data) VALUES (1, $1::jsonb)`,
      [JSON.stringify(DEFAULTS)],
    );
    return { ...DEFAULTS };
  }
  return { ...DEFAULTS, ...(found.rows[0].data || {}) };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  // Keep existing SMTP password when the form sends a blank field.
  if (Object.prototype.hasOwnProperty.call(patch, 'smtpPass') && !String(patch.smtpPass || '').trim()) {
    next.smtpPass = current.smtpPass || '';
  }
  await query(
    `INSERT INTO hr_settings (id, data) VALUES (1, $1::jsonb)
     ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = now()`,
    [JSON.stringify(next)],
  );
  return next;
}

export function money(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function moneyText(value) {
  return money(value).toFixed(2);
}

export function monthBounds(period) {
  const raw = String(period || '').trim();
  const now = new Date();
  const month = /^\d{4}-\d{2}$/.test(raw)
    ? raw
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  return {
    month,
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

export function inclusiveDays(start, end) {
  const a = new Date(`${start}T12:00:00`);
  const b = new Date(`${end}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0;
  return Math.floor((b - a) / 86400000) + 1;
}

export function shiftHours(startTime, endTime) {
  const [sh, sm] = String(startTime || '08:00').split(':').map(Number);
  const [eh, em] = String(endTime || '17:00').split(':').map(Number);
  let mins = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
  if (mins < 0) mins += 24 * 60;
  return mins / 60;
}

export function isSummerMidday(workDate, startTime, endTime, settings) {
  const date = String(workDate || '');
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const months = settings.summerMonths || [6, 7, 8, 9];
  if (!months.includes(month)) return false;
  // Spec window: 15 June – 15 September inclusive.
  if (month === 6 && day < 15) return false;
  if (month === 9 && day > 15) return false;
  const start = String(startTime || '');
  const end = String(endTime || '');
  const midStart = settings.summerMiddayStart || '12:30';
  const midEnd = settings.summerMiddayEnd || '15:00';
  return start < midEnd && end > midStart;
}
