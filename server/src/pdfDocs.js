import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import { amountInWords } from './letters.js';
import { money, moneyText } from './settings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GREEN = '#1f7a32';
const GREEN_DEEP = '#145226';
const GOLD = '#f5b301';
const INK = '#14331c';
const MUTED = '#5c6b60';
const LINE = '#d7e4d4';

const DEFAULT_COMPANY = {
  name: 'EGBE GROUP',
  legal: 'EGBE TECHNICAL SERVICES',
  tagline: 'Workforce · Payroll · Client billing',
  address: 'Biz business Entrance 01- office # 101 Salah Al dinst -Deria Dubai\n- UAE Seven solaire building M11, office 04 Al mamzar Dubai UAE.',
  trn: '104119354900003',
  vat: '104119354900003',
  phone: '',
  email: '',
  bankName: '',
  bankAccountName: '',
  bankIban: '',
  bankAccountNumber: '',
  bankSwift: '',
};

const INVOICE_GREEN = '#71913d';
const INVOICE_GOLD = '#c9ba2f';
const INVOICE_HEADER_FILL = '#d9dfef';
const INVOICE_INK = '#000000';
const INVOICE_MUTED = '#202020';

function invoiceAsset(...names) {
  for (const name of names) {
    const candidates = [
      path.resolve(__dirname, '../assets', name),
      path.resolve(__dirname, '../../client/public', name),
      path.resolve(__dirname, '../../client/dist', name),
      path.resolve(__dirname, '../uploads', name),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function formatInvoiceDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  }
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function monthNameFromPeriod(period, fallbackDate) {
  const raw = String(period || '').trim();
  if (/^\d{4}-\d{2}$/.test(raw)) {
    const [year, mon] = raw.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(new Date(year, mon - 1, 1));
  }
  if (raw) return raw;
  const date = fallbackDate ? new Date(fallbackDate) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(date);
}

function parseInvoiceLineWorker(line) {
  const desc = String(line.description || line.workerName || line.worker_name || '').trim();
  const parts = desc.split('·').map((part) => part.trim()).filter(Boolean);
  let name = desc || '—';
  let date = '';
  if (parts.length >= 3 && /^JO[#-]?\d+/i.test(parts[0])) {
    name = parts[1] || name;
    date = parts[2] || '';
  } else if (parts.length >= 2) {
    name = parts[0] || name;
    date = parts[1] || '';
  }
  return {
    name: String(name).replace(/\s+/g, ' ').trim() || '—',
    date: String(date).slice(0, 10),
    hours: Number(line.hours || 0),
    billRate: money(line.billRate || line.bill_rate),
    amount: money(line.amount),
  };
}

/** Invoice format that follows the EGBE paper template (monthly salary pro-rated by duty days). */
export const PRORATA_FORMAT = 'monthly_prorata';

export function isProRataInvoice(invoice) {
  return String(invoice?.invoice_format || invoice?.invoiceFormat || invoice?.format || '') === PRORATA_FORMAT;
}

/** Pro-rata divisor for the template invoice (the paper template divides by 28). */
export function proRataDivisor(settings = {}) {
  return Number(settings.invoiceProRataDays || 28) || 28;
}

/** Template daily rate: monthly ÷ divisor, cut (not rounded) to 2 decimals — 1650 ÷ 28 = 58.92. */
export function proRataDailyRate(monthly, divisor) {
  const value = Number(monthly) || 0;
  const days = Number(divisor) || 28;
  if (value <= 0) return 0;
  return Math.floor((value / days) * 100 + 1e-7) / 100;
}

/** Template line amount: duty days × template daily rate, rounded to fils. */
export function proRataLineAmount(days, monthly, divisor) {
  return Math.round((Number(days) || 0) * proRataDailyRate(monthly, divisor) * 100) / 100;
}

function roundDays(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Pro-rata template rows: hours = duty days, bill_rate = monthly salary, amount = stored line amount. */
function buildProRataInvoiceRows(lines, settings = {}) {
  const workingDays = proRataDivisor(settings);
  const byWorker = new Map();
  for (const line of lines || []) {
    const parsed = parseInvoiceLineWorker(line);
    const key = parsed.name.toLowerCase();
    if (!byWorker.has(key)) byWorker.set(key, { name: parsed.name, days: 0, amount: 0, rates: [] });
    const row = byWorker.get(key);
    row.days += Number(parsed.hours) || 0;
    row.amount += parsed.amount;
    if (parsed.billRate > 0) row.rates.push(parsed.billRate);
  }
  const rows = [...byWorker.values()].map((row) => {
    const monthlySalary = row.rates.length ? row.rates.reduce((sum, value) => sum + value, 0) / row.rates.length : 0;
    return {
      name: row.name,
      monthlySalary,
      dutyDays: roundDays(row.days),
      dailyRate: proRataDailyRate(monthlySalary, workingDays),
      netSalary: Math.round(row.amount * 100) / 100,
    };
  });
  return { rows, workingDays };
}

/**
 * Collapse stored invoice lines into the official employee-row template shape.
 * Manual manpower lines store: hours = duty days, bill_rate = monthly salary,
 * amount = days × (monthly ÷ workingDays). Timesheet prefill may still use real hours.
 */
function buildOfficialInvoiceRows(lines, settings = {}) {
  const dayHours = Number(settings.standardDayHours || 8) || 8;
  // Official EGBE tax-invoice template uses a 28-day pro-rata divisor.
  const workingDays = Number(settings.invoiceWorkingDays || 28) || 28;
  const byWorker = new Map();

  for (const line of lines || []) {
    const desc = String(line.description || '').trim();
    const sourceKey = String(line.source_key || line.sourceKey || '');
    // Flat job-order bills are fees, not monthly-salary duty-day rows.
    const joFee = sourceKey.startsWith('jo-bill:') || /^JO[#-]?\d+/i.test(desc.split('·')[0] || '');
    const parsed = parseInvoiceLineWorker(line);
    const key = `${joFee ? 'jo:' : ''}${parsed.name.toLowerCase()}`;
    if (!byWorker.has(key)) {
      byWorker.set(key, {
        name: parsed.name,
        dates: new Set(),
        hours: 0,
        amount: 0,
        rateSamples: [],
        joFee: false,
      });
    }
    const row = byWorker.get(key);
    if (joFee) row.joFee = true;
    if (parsed.date) row.dates.add(parsed.date);
    row.hours += parsed.hours;
    row.amount += parsed.amount;
    if (parsed.billRate > 0) row.rateSamples.push(parsed.billRate);
  }

  const rows = [...byWorker.values()].map((row) => {
    if (row.joFee) {
      const dutyDays = row.dates.size
        || (row.hours > 0 && row.hours <= 31 ? row.hours : 1);
      return {
        name: row.name,
        monthlySalary: row.amount,
        dutyDays,
        dailyRate: dutyDays > 0 ? row.amount / dutyDays : row.amount,
        netSalary: row.amount,
      };
    }
    const dutyFromDates = row.dates.size;
    const avgRate = row.rateSamples.length
      ? row.rateSamples.reduce((sum, value) => sum + value, 0) / row.rateSamples.length
      : 0;
    // Duty-day manpower entry: days are 1–31 and rate is a monthly salary (not an hourly rate).
    const dutyDayMode = !dutyFromDates && row.hours > 0 && row.hours <= 31 && avgRate >= 100;
    const dutyFromHours = row.hours > 0
      ? (dutyDayMode ? Math.round(row.hours * 100) / 100 : Math.round((row.hours / dayHours) * 100) / 100)
      : 0;
    const dutyDays = dutyFromDates || dutyFromHours || (row.amount > 0 ? 1 : 0);

    let dailyRate = 0;
    let monthlySalary = 0;
    if (dutyDayMode && avgRate > 0) {
      monthlySalary = avgRate;
      dailyRate = monthlySalary / workingDays;
    } else if (dutyDays > 0 && row.amount > 0) {
      dailyRate = row.amount / dutyDays;
      monthlySalary = dailyRate * workingDays;
    } else if (avgRate > 0) {
      dailyRate = avgRate * dayHours;
      monthlySalary = dailyRate * workingDays;
    }

    return {
      name: row.name,
      monthlySalary,
      dutyDays,
      dailyRate,
      netSalary: row.amount,
    };
  });

  return { rows, workingDays };
}

function drawInvoiceBrandBar(doc, y, width = 552) {
  const bar = invoiceAsset('invoice-bar.png');
  if (bar) {
    try {
      doc.image(bar, 22, y, { width, height: 14 });
      return y + 18;
    } catch {
      /* fall through */
    }
  }
  doc.save();
  doc.rect(22, y, width, 11).fill(INVOICE_GREEN);
  doc.rect(22, y + 11, width, 2.5).fill(INVOICE_GOLD);
  doc.restore();
  return y + 18;
}

/** Footer: green brand bar, then company phone · email · website from Settings beneath it. */
function drawInvoiceFooter(doc, company = {}, width = 552) {
  const parts = [
    company.phone ? `Tel: ${String(company.phone).trim()}` : '',
    company.email ? `Email: ${String(company.email).trim()}` : '',
    company.website ? `Web: ${String(company.website).trim()}` : '',
  ].filter(Boolean);
  const barY = doc.page.height - (parts.length ? 42 : 34);
  drawInvoiceBrandBar(doc, barY, width);
  if (!parts.length) return;
  // Text sits inside the bottom margin, so lift the margin while drawing to avoid an automatic page break.
  const bottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.save();
  doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(9)
    .text(parts.join('     |     '), 22, barY + 19, { width, align: 'center', lineBreak: false });
  doc.restore();
  doc.page.margins.bottom = bottom;
}

function resolveCompany(company) {
  return { ...DEFAULT_COMPANY, ...(company || {}) };
}

function logoCandidates() {
  return [
    path.resolve(__dirname, '../uploads/egbe-logo.png'),
    path.resolve(__dirname, '../assets/egbe-logo.png'),
    path.resolve(__dirname, '../../client/public/egbe-logo.png'),
    path.resolve(__dirname, '../../client/dist/egbe-logo.png'),
  ];
}

function findLogo() {
  for (const candidate of logoCandidates()) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function drawBrandMark(doc, x, y, size = 42) {
  doc.save();
  doc.circle(x + size / 2, y + size / 2, size / 2).fill(GREEN_DEEP);
  doc.circle(x + size / 2, y + size / 2, size / 2 - 3).fill('#ffffff');
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(11)
    .text('EGBE', x, y + size / 2 - 7, { width: size, align: 'center' });
  doc.restore();
}

function drawHeader(doc, { title, number, subtitle, company }) {
  const brand = resolveCompany(company);
  const logo = findLogo();
  const top = 40;
  if (logo) {
    try {
      doc.image(logo, 48, top, { fit: [48, 48] });
    } catch {
      drawBrandMark(doc, 48, top, 48);
    }
  } else {
    drawBrandMark(doc, 48, top, 48);
  }

  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(16).text(brand.name, 108, top + 4);
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(brand.tagline, 108, top + 24);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18).text(title, 48, 108, { align: 'right', width: 500 });
  if (number) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(number, 48, 130, { align: 'right', width: 500 });
  }
  if (subtitle) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(subtitle, 48, number ? 144 : 130, { align: 'right', width: 500 });
  }

  doc.rect(48, 168, 500, 4).fill(GREEN);
  doc.rect(48, 172, 120, 3).fill(GOLD);
  return 190;
}

function drawBrandFooter(doc, note) {
  // Keep footer above PDFKit bottom margin (maxY ≈ height - 48) so .text()
  // does not auto-create a trailing blank page.
  const y = doc.page.height - 78;
  const bottomMargin = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.rect(48, y, 500, 4).fill(GREEN);
  doc.rect(48, y + 4, 140, 3).fill(GOLD);
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(8)
    .text('EGBE Group', 48, y + 12, { width: 160, lineBreak: false });
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
    .text(note || 'Generated by EGBE HR. Amounts are in AED.', 200, y + 12, {
      width: 348,
      align: 'right',
      lineBreak: false,
    });
  doc.page.margins.bottom = bottomMargin;
}

function drawFooter(doc, note) {
  drawBrandFooter(doc, note);
}

function tableHeader(doc, y, columns) {
  doc.rect(48, y, 500, 22).fill('#eef6ea');
  let x = 52;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9);
  for (const col of columns) {
    doc.text(col.label, x, y + 6, { width: col.width, align: col.align || 'left' });
    x += col.width;
  }
  return y + 26;
}

function moneyCell(value) {
  return `${moneyText(value)}`;
}

function periodLabel(period) {
  const raw = String(period || '');
  if (!/^\d{4}-\d{2}$/.test(raw)) return raw || '—';
  const [year, mon] = raw.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
}

function maskIban(iban) {
  const clean = String(iban || '').replace(/\s+/g, '');
  if (clean.length < 4) return clean || '—';
  return `•••• ${clean.slice(-4)}`;
}

function drawInfoCell(doc, x, y, width, label, value) {
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(String(label || '').toUpperCase(), x, y, { width });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10)
    .text(String(value || '—'), x, y + 11, { width, lineGap: 1 });
  return y + 36;
}

export function buildPayslipPdf(payload) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const buffers = [];
  doc.on('data', (chunk) => buffers.push(chunk));

  const company = resolveCompany(payload.company);
  const worker = payload.worker || {};
  const slip = payload.payslip || {};
  const currency = slip.currency || 'AED';
  const allLines = Array.isArray(slip.lines) && slip.lines.length
    ? slip.lines
    : [
      { label: 'Basic salary', amount: slip.basic },
      { label: 'Housing allowance', amount: slip.allowHousing || slip.allow_housing },
      { label: 'Transport allowance', amount: slip.allowTransport || slip.allow_transport },
      { label: 'Food allowance', amount: slip.allowFood || slip.allow_food },
      { label: 'Other allowance', amount: slip.allowOther || slip.allow_other },
      { label: 'Overtime', amount: slip.overtimePay || slip.overtime_pay },
      { label: 'Leave pay', amount: slip.leavePay || slip.leave_pay },
      { label: 'Advance recovery', amount: money(-(money(slip.advanceRecovery || slip.advance_recovery))) },
      { label: 'Other deductions', amount: money(-(money(slip.otherDeductions || slip.other_deductions))) },
      { label: 'Unpaid leave deduction', amount: money(-(money(slip.unpaidDeduction || slip.unpaid_deduction))) },
    ];

  const earnings = [];
  const deductions = [];
  for (const line of allLines) {
    const amount = money(line.amount);
    if (!amount) continue;
    if (amount < 0) deductions.push({ label: line.label, amount: Math.abs(amount) });
    else earnings.push({ label: line.label, amount });
  }
  if (!earnings.length && money(slip.basic)) {
    earnings.push({ label: 'Basic salary', amount: money(slip.basic) });
  }

  const gross = money(slip.gross) || earnings.reduce((sum, row) => sum + row.amount, 0);
  const totalDeductions = deductions.reduce((sum, row) => sum + row.amount, 0)
    || money(slip.advanceRecovery || slip.advance_recovery)
    + money(slip.otherDeductions || slip.other_deductions)
    + money(slip.unpaidDeduction || slip.unpaid_deduction);
  const net = money(slip.net);
  const issued = slip.issuedAt || slip.issued_at
    ? new Date(slip.issuedAt || slip.issued_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';

  const logo = findLogo();
  const top = 36;
  if (logo) {
    try { doc.image(logo, 48, top, { fit: [44, 44] }); }
    catch { drawBrandMark(doc, 48, top, 44); }
  } else {
    drawBrandMark(doc, 48, top, 44);
  }

  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(15).text(company.name || company.legal, 104, top + 2);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
    .text([company.address, company.trn ? `TRN ${company.trn}` : null].filter(Boolean).join('  ·  ') || company.tagline, 104, top + 22, { width: 260 });

  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(20)
    .text('PAY SLIP', 320, top + 2, { width: 228, align: 'right' });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11)
    .text(periodLabel(slip.period), 320, top + 26, { width: 228, align: 'right' });
  if (issued) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
      .text(`Generated ${issued}`, 320, top + 42, { width: 228, align: 'right' });
  }

  doc.rect(48, 92, 500, 3).fill(GREEN);
  doc.rect(48, 95, 110, 2).fill(GOLD);

  let y = 112;
  doc.rect(48, y, 500, 118).fill('#f4faf3');
  const info = [
    ['Employee name', worker.name || 'Worker'],
    ['Employee ID', worker.employeeId || worker.wpsId || '—'],
    ['Email', worker.email || '—'],
    ['Designation', worker.trade || worker.designation || '—'],
    ['Department', worker.department || 'Workforce'],
    ['Bank', worker.bankName || '—'],
    ['Account / IBAN', maskIban(worker.iban)],
    ['Payment mode', worker.paymentMode || 'Bank Transfer'],
  ];
  for (let i = 0; i < info.length; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = 60 + col * 122;
    const cellY = y + 14 + row * 48;
    drawInfoCell(doc, x, cellY, 112, info[i][0], info[i][1]);
  }

  y = 250;
  const colW = 238;
  const leftX = 48;
  const rightX = 310;

  function drawMoneyBlock(title, rows, x, startY, totalLabel, totalValue) {
    let cursor = startY;
    doc.rect(x, cursor, colW, 26).fill(GREEN_DEEP);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text(title, x + 12, cursor + 8);
    cursor += 26;
    doc.rect(x, cursor, colW, Math.max(28, rows.length * 22 + 40)).strokeColor(LINE).stroke();
    cursor += 10;
    if (!rows.length) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('None', x + 12, cursor);
      cursor += 22;
    } else {
      for (const row of rows) {
        doc.fillColor(INK).font('Helvetica').fontSize(9.5)
          .text(String(row.label), x + 12, cursor, { width: 130 })
          .text(`${currency} ${moneyText(row.amount)}`, x + 12, cursor, { width: colW - 24, align: 'right' });
        cursor += 20;
      }
    }
    doc.moveTo(x + 12, cursor).lineTo(x + colW - 12, cursor).strokeColor(LINE).stroke();
    cursor += 8;
    doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(10)
      .text(totalLabel, x + 12, cursor, { width: 110 })
      .text(`${currency} ${moneyText(totalValue)}`, x + 12, cursor, { width: colW - 24, align: 'right' });
    return startY + 26 + Math.max(28, rows.length * 22 + 40);
  }

  const leftBottom = drawMoneyBlock('EARNINGS', earnings, leftX, y, 'Gross earnings', gross);
  const rightBottom = drawMoneyBlock('DEDUCTIONS', deductions.length ? deductions : [{ label: 'No deductions', amount: 0 }], rightX, y, 'Total deductions', totalDeductions);
  y = Math.max(leftBottom, rightBottom) + 18;

  const stats = [
    ['Working days', slip.workingDays ?? slip.working_days ?? '—'],
    ['Paid leaves', slip.paidLeaves ?? slip.paid_leaves ?? '—'],
    ['Absence & unpaid', slip.unpaidDays ?? slip.unpaid_days ?? '—'],
    ['Days paid', slip.daysPaid ?? slip.days_paid ?? '—'],
  ];
  doc.rect(48, y, 500, 52).fill('#eef6ea');
  stats.forEach(([label, value], index) => {
    const x = 60 + index * 122;
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(label.toUpperCase(), x, y + 10, { width: 110 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(String(value), x, y + 24, { width: 110 });
  });

  y += 68;
  doc.rect(48, y, 500, 56).fill(GREEN_DEEP);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12).text('NET PAY', 64, y + 20);
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(18)
    .text(`${currency} ${moneyText(net)}`, 48, y + 16, { width: 484, align: 'right' });

  y += 72;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text(`Amount in words: ${amountInWords(net, currency)}`, 48, y, { width: 500 });
  y += 22;
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text('This is a computer-generated payslip and does not require a physical signature.', 48, y, { width: 500 });

  drawFooter(doc, `${company.legal || company.name} payslip · Amounts in ${currency}.`);
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
}

export function buildInvoicePdf(payload) {
  const doc = new PDFDocument({
    size: [597, 843],
    margin: 22,
  });
  const buffers = [];
  doc.on('data', (chunk) => buffers.push(chunk));

  const invoice = payload.invoice || {};
  const client = payload.client || {};
  const company = resolveCompany(payload.company);
  const settings = payload.settings || {};
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  const proRata = isProRataInvoice(invoice);
  const { rows: employeeRows, workingDays } = proRata
    ? buildProRataInvoiceRows(lines, settings)
    : buildOfficialInvoiceRows(lines, settings);

  const issuedAt = invoice.issuedAt || invoice.issued_at || invoice.createdAt || invoice.created_at || new Date();
  const invoiceDate = formatInvoiceDate(issuedAt);
  const periodMonth = monthNameFromPeriod(invoice.period, issuedAt);
  const dutyMonthLabel = periodMonth || 'Month';
  const invoiceNo = invoice.number || `INV-${invoice.id || ''}`;
  const clientName = client.legalName || client.legal_name || invoice.clientName || invoice.client_name || 'Client';
  const clientAddress = String(client.address || client.registeredAddress || client.registered_address || '').trim();
  const clientTrn = String(client.trn || invoice.trn || '').trim();
  const companyTrn = String(company.trn || DEFAULT_COMPANY.trn).trim();
  const companyAddress = String(company.address || DEFAULT_COMPANY.address).trim();

  const pageWidth = doc.page.width;
  const contentLeft = 22;
  const contentRight = pageWidth - 22;
  const contentWidth = contentRight - contentLeft;

  // --- Header: logo + company address ---
  const logo = invoiceAsset('invoice-logo.png', 'egbe-logo.png') || findLogo();
  if (logo) {
    try {
      doc.image(logo, contentLeft + 4, 18, { fit: [78, 78] });
    } catch {
      drawBrandMark(doc, contentLeft + 8, 28, 58);
    }
  } else {
    drawBrandMark(doc, contentLeft + 8, 28, 58);
  }

  doc.fillColor(INVOICE_INK).font('Times-Roman').fontSize(11)
    .text(companyAddress, 250, 34, {
      width: contentRight - 250,
      align: 'left',
      lineGap: 2,
    });

  let y = drawInvoiceBrandBar(doc, 100, contentWidth);

  // --- Title / date / invoice meta ---
  y += 18;
  doc.fillColor(INVOICE_INK).font('Times-Roman').fontSize(18)
    .text('TAX INVOICE', contentLeft, y, { width: contentWidth, align: 'center' });
  y += 24;
  doc.font('Times-Roman').fontSize(16)
    .text(invoiceDate, contentLeft, y, { width: contentWidth, align: 'right' });

  y += 28;
  doc.font('Helvetica-Bold').fontSize(11.5)
    .text(`Invoice No: ${invoiceNo}`, contentLeft, y, { width: 280 });
  if (companyTrn) {
    doc.font('Helvetica-Bold').fontSize(11.5)
      .text(`TRN NO: ${companyTrn}`, contentLeft, y, { width: contentWidth, align: 'right' });
  }

  y += 24;
  doc.font('Helvetica').fontSize(10).fillColor(INVOICE_INK)
    .text(clientName, contentLeft, y, { width: 420 });
  y += 14;
  if (clientAddress) {
    const addressHeight = doc.heightOfString(clientAddress, { width: 420 });
    doc.text(clientAddress, contentLeft, y, { width: 420 });
    y += Math.max(14, addressHeight + 2);
  }
  // Reference template: client TRN under bill-to block.
  if (clientTrn) {
    doc.fillColor(INVOICE_MUTED).font('Helvetica').fontSize(10)
      .text(`TRN NO: ${clientTrn}`, contentLeft, y, { width: 360 });
    y += 16;
  }

  y += 8;
  doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(16)
    .text(
      periodMonth ? `Invoice for the month of ${periodMonth}` : 'TAX INVOICE',
      contentLeft,
      y,
      { width: contentWidth, align: 'center' },
    );
  y += 28;

  // --- Employee table (official template: Employees | Duty days | Monthly | Amount) ---
  const cols = [
    { key: 'name', x: contentLeft, width: 170 },
    { key: 'days', x: contentLeft + 170, width: 110 },
    { key: 'monthly', x: contentLeft + 280, width: 130 },
    { key: 'amount', x: contentLeft + 410, width: contentWidth - 410 },
  ];
  const headerHeight = 28;
  const rowHeight = 16;

  function drawTableGrid(topY, bottomY) {
    doc.save();
    doc.lineWidth(0.6).strokeColor('#808080');
    doc.rect(contentLeft, topY, contentWidth, bottomY - topY).stroke();
    for (const col of cols.slice(1)) {
      doc.moveTo(col.x, topY).lineTo(col.x, bottomY).stroke();
    }
    doc.restore();
  }

  function drawHeaderRow(topY) {
    doc.save();
    doc.rect(contentLeft, topY, contentWidth, headerHeight).fill(INVOICE_HEADER_FILL);
    doc.restore();
    drawTableGrid(topY, topY + headerHeight);
    doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(11);
    doc.text('Employees', cols[0].x + 6, topY + 8, { width: cols[0].width - 10 });
    doc.text(`Duty Days\n(${dutyMonthLabel})`, cols[1].x + 4, topY + 3, { width: cols[1].width - 8, align: 'center', lineGap: 0 });
    doc.text('Monthly Salary\n(AED)', cols[2].x + 4, topY + 3, { width: cols[2].width - 8, align: 'center', lineGap: 0 });
    doc.text('Amount (AED)', cols[3].x + 4, topY + 8, { width: cols[3].width - 8, align: 'center' });
    return topY + headerHeight;
  }

  function ensureTableSpace(needed) {
    if (y + needed <= doc.page.height - 120) return;
    drawInvoiceFooter(doc, company, contentWidth);
    doc.addPage({ size: [597, 843], margin: 22 });
    y = drawInvoiceBrandBar(doc, 24, contentWidth) + 12;
    y = drawHeaderRow(y);
  }

  y = drawHeaderRow(y);

  let totalMonthly = 0;
  let totalDays = 0;
  let totalNet = 0;
  let sampleMonthly = 0;
  let sampleDaily = 0;

  if (!employeeRows.length) {
    ensureTableSpace(rowHeight);
    const top = y;
    y += rowHeight;
    drawTableGrid(top, y);
    doc.fillColor(INVOICE_MUTED).font('Helvetica').fontSize(10)
      .text('No employee lines on this invoice.', cols[0].x + 6, top + 3, { width: 300 });
  }

  employeeRows.forEach((row) => {
    ensureTableSpace(rowHeight);
    const top = y;
    y += rowHeight;
    drawTableGrid(top, y);
    doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(11);
    doc.text(row.name, cols[0].x + 6, top + 2, { width: cols[0].width - 10 });
    doc.text(String(row.dutyDays), cols[1].x + 4, top + 2, { width: cols[1].width - 8, align: 'center' });
    doc.text(moneyText(row.monthlySalary), cols[2].x + 4, top + 2, { width: cols[2].width - 8, align: 'right' });
    doc.text(moneyText(row.netSalary), cols[3].x + 4, top + 2, { width: cols[3].width - 8, align: 'right' });
    totalMonthly += Number(row.monthlySalary || 0);
    totalDays += Number(row.dutyDays || 0);
    totalNet += Number(row.netSalary || 0);
    if (!sampleMonthly && row.monthlySalary) sampleMonthly = row.monthlySalary;
    if (!sampleDaily && row.dailyRate) sampleDaily = row.dailyRate;
  });

  ensureTableSpace(rowHeight);
  {
    const top = y;
    y += rowHeight;
    drawTableGrid(top, y);
    doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(11);
    doc.text('TOTAL', cols[0].x + 6, top + 2, { width: cols[0].width - 10 });
    doc.text(String(roundDays(totalDays)), cols[1].x + 4, top + 2, { width: cols[1].width - 8, align: 'center' });
    doc.text(moneyText(totalMonthly), cols[2].x + 4, top + 2, { width: cols[2].width - 8, align: 'right' });
    doc.text(moneyText(totalNet), cols[3].x + 4, top + 2, { width: cols[3].width - 8, align: 'right' });
  }

  // --- Summary block (matches official template order) ---
  y += 28;
  const vatAmount = money(invoice.vat);
  const deductionAmount = money(invoice.deduction || invoice.deductions || 0);
  const payable = money(invoice.total) || Math.max(0, totalNet + vatAmount - deductionAmount);
  const monthlyPerEmployee = sampleMonthly || (sampleDaily ? sampleDaily * workingDays : 0);
  const dailyProRata = proRata
    ? proRataDailyRate(monthlyPerEmployee, workingDays)
    : sampleDaily || (monthlyPerEmployee ? monthlyPerEmployee / workingDays : 0);
  const summaryRows = [
    ['Monthly salary per employee', moneyText(monthlyPerEmployee)],
    [`Daily pro-rata rate (AED ${moneyText(monthlyPerEmployee)} ÷ ${workingDays})`, moneyText(dailyProRata)],
    ['VAT', moneyText(vatAmount)],
    ['Total duty days', String(roundDays(totalDays))],
    ['Deduction', moneyText(deductionAmount)],
    ['Total amount payable', moneyText(payable)],
  ];
  if (proRata) {
    doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(11)
      .text('Calculation Basis', contentLeft + 8, y);
    y += 16;
  }

  const summaryWidth = 340;
  const summaryLeft = contentLeft + 8;
  const summaryValueWidth = 110;
  const summaryLabelWidth = summaryWidth - summaryValueWidth;
  const summaryPadX = 6;
  const summaryPadY = 3;
  const summaryFontSize = 11;
  let summaryY = y;
  summaryRows.forEach((pair) => {
    doc.font('Helvetica').fontSize(summaryFontSize);
    const labelHeight = Math.max(
      12,
      doc.heightOfString(pair[0], { width: summaryLabelWidth - summaryPadX * 2 }),
    );
    const valueHeight = Math.max(
      12,
      doc.heightOfString(pair[1], { width: summaryValueWidth - summaryPadX * 2 }),
    );
    const boxHeight = Math.max(16, Math.ceil(Math.max(labelHeight, valueHeight) + summaryPadY * 2));
    doc.save();
    doc.lineWidth(0.6).strokeColor('#808080');
    doc.rect(summaryLeft, summaryY, summaryLabelWidth, boxHeight).stroke();
    doc.rect(summaryLeft + summaryLabelWidth, summaryY, summaryValueWidth, boxHeight).stroke();
    doc.restore();
    doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(summaryFontSize)
      .text(pair[0], summaryLeft + summaryPadX, summaryY + summaryPadY, {
        width: summaryLabelWidth - summaryPadX * 2,
      })
      .text(pair[1], summaryLeft + summaryLabelWidth + summaryPadX, summaryY + summaryPadY, {
        width: summaryValueWidth - summaryPadX * 2,
        align: 'right',
      });
    summaryY += boxHeight;
  });
  y = summaryY + 22;

  const words = amountInWords(payable, 'AED').replace(/^AED\s+/i, '').replace(/\s+Only$/i, ' Only');
  doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(11)
    .text('Total in Dirham:   ', contentLeft, y, { continued: true })
    .font('Helvetica-Bold').fontSize(13.5)
    .text(words, { continued: true })
    .font('Helvetica').fontSize(11)
    .text('   .');

  // Stamp / seal (place invoice-stamp.png in server/assets to match paper template)
  const stamp = invoiceAsset('invoice-stamp.png');
  if (stamp) {
    try {
      doc.image(stamp, contentLeft + 8, doc.page.height - 150, { fit: [120, 110] });
    } catch {
      /* ignore */
    }
  }

  drawInvoiceFooter(doc, company, contentWidth);
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
}

/** Recruitment fee invoice — same TAX INVOICE shell as ops invoices, fee line items instead of employee rows. */
export function buildRecruitmentInvoicePdf(payload) {
  const doc = new PDFDocument({
    size: [597, 843],
    margin: 22,
  });
  const buffers = [];
  doc.on('data', (chunk) => buffers.push(chunk));

  const invoice = payload.invoice || {};
  const client = payload.client || {};
  const company = resolveCompany(payload.company);
  const issuedAt = invoice.issueDate || invoice.issue_date || invoice.createdAt || invoice.created_at || new Date();
  const invoiceDate = formatInvoiceDate(issuedAt);
  const invoiceNo = invoice.invoiceReference || invoice.invoice_reference || `RINV-${invoice.id || ''}`;
  const clientName = client.legalName || client.legal_name || invoice.clientName || invoice.client_name || 'Client';
  const clientAddress = String(client.address || client.registeredAddress || client.registered_address || '').trim();
  const companyTrn = String(company.trn || DEFAULT_COMPANY.trn).trim();
  const companyVat = String(company.vat || company.trn || DEFAULT_COMPANY.vat || DEFAULT_COMPANY.trn).trim();
  const companyAddress = String(company.address || DEFAULT_COMPANY.address).trim();
  const currency = invoice.currency || 'AED';
  const amountDue = money(invoice.amountDue || invoice.amount_due || invoice.totalFee || invoice.total_fee || 0);
  const amountPaid = money(invoice.amountPaid || invoice.amount_paid || 0);
  const balance = Math.max(0, amountDue - amountPaid);
  const typeLabel = String(invoice.invoiceType || invoice.invoice_type || 'fee').replace(/_/g, ' ');

  const pageWidth = doc.page.width;
  const contentLeft = 22;
  const contentRight = pageWidth - 22;
  const contentWidth = contentRight - contentLeft;

  const logo = invoiceAsset('invoice-logo.png', 'egbe-logo.png') || findLogo();
  if (logo) {
    try {
      doc.image(logo, contentLeft + 4, 18, { fit: [78, 78] });
    } catch {
      drawBrandMark(doc, contentLeft + 8, 28, 58);
    }
  } else {
    drawBrandMark(doc, contentLeft + 8, 28, 58);
  }

  doc.fillColor(INVOICE_INK).font('Times-Roman').fontSize(11)
    .text(companyAddress, 250, 34, {
      width: contentRight - 250,
      align: 'left',
      lineGap: 2,
    });

  let y = drawInvoiceBrandBar(doc, 100, contentWidth);

  y += 18;
  doc.fillColor(INVOICE_INK).font('Times-Roman').fontSize(18)
    .text('TAX INVOICE', contentLeft, y, { width: contentWidth, align: 'center' });
  y += 24;
  doc.font('Times-Roman').fontSize(16)
    .text(invoiceDate, contentLeft, y, { width: contentWidth, align: 'right' });

  y += 28;
  doc.font('Helvetica-Bold').fontSize(11.5)
    .text(`Invoice No: ${invoiceNo}`, contentLeft, y, { width: 280 });
  if (companyTrn) {
    doc.font('Helvetica-Bold').fontSize(11.5)
      .text(`TRN NO: ${companyTrn}`, contentLeft, y, { width: contentWidth, align: 'right' });
  }

  y += 24;
  doc.font('Helvetica').fontSize(10).fillColor(INVOICE_INK)
    .text(clientName, contentLeft, y, { width: 360 });
  y += 14;
  if (clientAddress) {
    const addressHeight = doc.heightOfString(clientAddress, { width: 360 });
    doc.text(clientAddress, contentLeft, y, { width: 360 });
    y += Math.max(14, addressHeight + 2);
  }
  doc.text('DUBAI | UNITED ARAB EMIRATES', contentLeft, y, { width: 360 });
  y += 16;
  if (companyVat) {
    doc.fillColor(INVOICE_MUTED).font('Helvetica').fontSize(10)
      .text(`VAT;${companyVat}`, contentLeft, y, { width: 360 });
    y += 18;
  }

  y += 8;
  doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(16)
    .text(`Recruitment fee — ${typeLabel}`, contentLeft, y, { width: contentWidth, align: 'center' });
  y += 28;

  const cols = [
    { key: 'no', x: contentLeft, width: 36 },
    { key: 'desc', x: contentLeft + 36, width: contentWidth - 160 },
    { key: 'amt', x: contentLeft + contentWidth - 124, width: 124 },
  ];
  const headerHeight = 28;
  const rowHeight = 22;

  function drawTableGrid(topY, bottomY) {
    doc.save();
    doc.lineWidth(0.6).strokeColor('#808080');
    doc.rect(contentLeft, topY, contentWidth, bottomY - topY).stroke();
    for (const col of cols.slice(1)) {
      doc.moveTo(col.x, topY).lineTo(col.x, bottomY).stroke();
    }
    doc.restore();
  }

  function drawHeaderRow(topY) {
    drawTableGrid(topY, topY + headerHeight);
    doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(11);
    doc.text('No.', cols[0].x + 4, topY + 8, { width: cols[0].width - 6, align: 'center' });
    doc.text('Description', cols[1].x + 4, topY + 8, { width: cols[1].width - 8 });
    doc.text(`Amount (${currency})`, cols[2].x + 4, topY + 8, { width: cols[2].width - 8, align: 'right' });
    return topY + headerHeight;
  }

  y = drawHeaderRow(y);

  const dueLabel = invoice.dueDate || invoice.due_date
    ? `Due ${invoice.dueDate || invoice.due_date}`
    : null;
  const notes = String(invoice.notes || '').trim();
  const lineItems = [
    {
      desc: [`Recruitment ${typeLabel} fee`, dueLabel, notes ? notes.slice(0, 180) : null]
        .filter(Boolean)
        .join('\n'),
      amount: amountDue,
    },
  ];

  lineItems.forEach((row, index) => {
    const top = y;
    const descH = Math.max(rowHeight, doc.heightOfString(row.desc, { width: cols[1].width - 8 }) + 8);
    y += descH;
    drawTableGrid(top, y);
    doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(11);
    doc.text(String(index + 1), cols[0].x + 2, top + 4, { width: cols[0].width - 4, align: 'center' });
    doc.text(row.desc, cols[1].x + 4, top + 4, { width: cols[1].width - 8 });
    doc.text(moneyText(row.amount), cols[2].x + 4, top + 4, { width: cols[2].width - 8, align: 'right' });
  });

  {
    const top = y;
    y += rowHeight;
    drawTableGrid(top, y);
    doc.fillColor(INVOICE_INK).font('Helvetica-Bold').fontSize(11);
    doc.text('TOTAL', cols[1].x + 4, top + 4, { width: cols[1].width - 8 });
    doc.text(moneyText(amountDue), cols[2].x + 4, top + 4, { width: cols[2].width - 8, align: 'right' });
  }

  y += 28;
  const summaryRows = [
    ['Amount due', moneyText(amountDue)],
    ['Amount paid', moneyText(amountPaid)],
    ['Balance', moneyText(balance)],
    ['Status', String(invoice.status || 'issued').replace(/_/g, ' ')],
  ];
  const summaryWidth = 320;
  const summaryLeft = contentLeft + 8;
  const summaryValueWidth = 100;
  const summaryLabelWidth = summaryWidth - summaryValueWidth;
  let summaryY = y;
  summaryRows.forEach((pair) => {
    const rowH = 18;
    doc.save();
    doc.lineWidth(0.6).strokeColor('#808080');
    doc.rect(summaryLeft, summaryY, summaryLabelWidth, rowH).stroke();
    doc.rect(summaryLeft + summaryLabelWidth, summaryY, summaryValueWidth, rowH).stroke();
    doc.restore();
    doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(11)
      .text(pair[0], summaryLeft + 6, summaryY + 3, { width: summaryLabelWidth - 12 })
      .text(pair[1], summaryLeft + summaryLabelWidth + 6, summaryY + 3, {
        width: summaryValueWidth - 12,
        align: 'right',
      });
    summaryY += rowH;
  });
  y = summaryY + 22;

  const words = amountInWords(amountDue, currency).replace(new RegExp(`^${currency}\\s+`, 'i'), '').replace(/\s+Only$/i, ' Only');
  doc.fillColor(INVOICE_INK).font('Helvetica').fontSize(11)
    .text(`Total in ${currency}:   `, contentLeft, y, { continued: true })
    .font('Helvetica-Bold').fontSize(13.5)
    .text(words, { continued: true })
    .font('Helvetica').fontSize(11)
    .text('   .');

  const stamp = invoiceAsset('invoice-stamp.png');
  if (stamp) {
    try {
      doc.image(stamp, contentLeft + 8, doc.page.height - 150, { fit: [120, 110] });
    } catch {
      /* ignore */
    }
  }

  drawInvoiceFooter(doc, company, contentWidth);
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
}

/** Professional recruitment fee agreement PDF. */
export function buildRecruitmentAgreementPdf(payload) {
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  const buffers = [];
  doc.on('data', (chunk) => buffers.push(chunk));

  const agreement = payload.agreement || {};
  const client = payload.client || {};
  const company = resolveCompany(payload.company);
  const feeMethod = String(agreement.feeMethod || agreement.fee_method || 'fixed').replace(/_/g, ' ');
  const feeValue = agreement.feeValue ?? agreement.fee_value ?? '—';
  const currency = agreement.currency || 'AED';
  const status = String(agreement.status || 'draft').replace(/_/g, ' ');

  let y = drawHeader(doc, {
    title: 'Recruitment Fee Agreement',
    number: agreement.agreementReference || agreement.agreement_reference || `AGR #${agreement.id || ''}`,
    subtitle: `${status} · Version ${agreement.version || 1}`,
    company,
  });

  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('SUPPLIER', 48, y);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(company.legal, 48, y + 14);
  doc.fillColor(MUTED).font('Helvetica').fontSize(10)
    .text([company.address, company.trn ? `TRN ${company.trn}` : null].filter(Boolean).join('\n'), 48, y + 32, { width: 230 });

  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('CLIENT', 300, y);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12)
    .text(client.legalName || client.legal_name || agreement.clientName || 'Client', 300, y + 14, { width: 240 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(10)
    .text([
      client.trn ? `TRN ${client.trn}` : null,
      client.tradeLicence || client.trade_licence ? `Licence ${client.tradeLicence || client.trade_licence}` : null,
      client.registeredAddress || client.registered_address || client.address || null,
    ].filter(Boolean).join('\n') || '—', 300, y + 32, { width: 240 });

  y += 120;
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(11).text('Commercial terms', 48, y);
  y += 18;
  const terms = [
    ['Reference', agreement.agreementReference || agreement.agreement_reference || '—'],
    ['Fee method', feeMethod],
    ['Fee value', `${feeValue} ${currency}`],
    ['Fee trigger', String(agreement.feeTrigger || agreement.fee_trigger || '—').replace(/_/g, ' ')],
    ['Advance', agreement.advanceEnabled || agreement.advance_enabled
      ? `${agreement.advancePercentage || agreement.advance_percentage || 50}%`
      : 'Not applicable'],
    ['Refund policy', String(agreement.refundPolicy || agreement.refund_policy || '—').replace(/_/g, ' ')],
    ['Protection period', `${agreement.protectionPeriodDays || agreement.protection_period_days || 365} days`],
    ['Status', status],
    ['Accepted', agreement.acceptedAt || agreement.accepted_at || 'Pending acceptance'],
  ];
  doc.font('Helvetica').fontSize(10);
  for (const [label, value] of terms) {
    if (y > 720) {
      drawFooter(doc, 'EGBE Group recruitment fee agreement.');
      doc.addPage();
      y = drawHeader(doc, {
        title: 'Recruitment Fee Agreement (cont.)',
        number: agreement.agreementReference || agreement.agreement_reference || '',
      });
    }
    doc.fillColor(MUTED).text(label, 48, y, { width: 160 });
    doc.fillColor(INK).text(String(value || '—'), 220, y, { width: 320 });
    y += 16;
  }

  const termsText = String(agreement.termsText || agreement.terms_text || '').trim();
  if (termsText) {
    y += 16;
    if (y > 680) {
      drawFooter(doc, 'EGBE Group recruitment fee agreement.');
      doc.addPage();
      y = drawHeader(doc, {
        title: 'Recruitment Fee Agreement (cont.)',
        number: agreement.agreementReference || agreement.agreement_reference || '',
      });
    }
    doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(11).text('Terms & conditions', 48, y);
    y += 16;
    doc.fillColor(INK).font('Helvetica').fontSize(9.5)
      .text(termsText, 48, y, { width: 500, align: 'justify', lineGap: 2 });
    y = doc.y + 24;
  }

  y = Math.max(y + 12, 620);
  if (y > 700) {
    drawFooter(doc, 'EGBE Group recruitment fee agreement.');
    doc.addPage();
    y = 80;
  }
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('CLIENT SIGNATURE', 48, y);
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('EGBE SIGNATURE', 300, y);
  y += 28;
  doc.moveTo(48, y).lineTo(230, y).strokeColor(LINE).stroke();
  doc.moveTo(300, y).lineTo(520, y).strokeColor(LINE).stroke();
  y += 8;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text(client.ownerName || client.owner_name || 'Authorised signatory', 48, y, { width: 180 })
    .text(company.defaultSignatoryName || 'Authorised signatory', 300, y, { width: 180 });
  y += 24;
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text('This agreement is generated from the live recruitment fee record in EGBE HR. Acceptance in the client portal constitutes agreement to these terms.', 48, y, { width: 500 });

  drawFooter(doc, 'EGBE Group recruitment fee agreement. Amounts are in AED unless stated.');
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
}

export function buildContractPdf(payload) {
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  const buffers = [];
  doc.on('data', (chunk) => buffers.push(chunk));

  const contract = payload.contract || {};
  const client = payload.client || {};
  const company = resolveCompany(payload.company);
  const rates = Array.isArray(payload.rates) ? payload.rates : [];
  const typeLabel = String(contract.type || 'hourly').replace(/_/g, ' ');

  let y = drawHeader(doc, {
    title: 'Supply Agreement',
    number: contract.reference || `Contract #${contract.id || ''}`,
    subtitle: `${typeLabel} · ${contract.status || 'draft'}`,
    company,
  });

  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('SUPPLIER', 48, y);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(company.legal, 48, y + 14);
  doc.fillColor(MUTED).font('Helvetica').fontSize(10)
    .text([company.address, company.trn ? `TRN ${company.trn}` : null, contract.egbeSignatory ? `Signatory: ${contract.egbeSignatory}` : null]
      .filter(Boolean).join('\n'), 48, y + 32, { width: 230 });

  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('CLIENT', 300, y);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12)
    .text(client.legalName || client.legal_name || contract.clientName || 'Client', 300, y + 14, { width: 240 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(10)
    .text([
      client.trn ? `TRN ${client.trn}` : null,
      client.tradeLicence || client.trade_licence ? `Licence ${client.tradeLicence || client.trade_licence}` : null,
      client.registeredAddress || client.registered_address || client.address || null,
      client.ownerName || client.owner_name || contract.clientSignatory
        ? `Signatory: ${contract.clientSignatory || client.ownerName || client.owner_name}`
        : null,
    ].filter(Boolean).join('\n') || '—', 300, y + 32, { width: 240 });

  y += 120;
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(11).text('Supply terms', 48, y);
  y += 18;
  const terms = [
    ['Reference', contract.reference || '—'],
    ['Type', typeLabel],
    ['Status', String(contract.status || 'draft').replace(/_/g, ' ')],
    ['Start', contract.startDate || contract.start_date || '—'],
    ['End', contract.endDate || contract.end_date || '—'],
    ['Duration (days)', String(contract.durationDays ?? contract.duration_days ?? '—')],
    ['Agreed headcount', String(contract.headcount ?? '—')],
    ['Primary site', contract.primarySiteName || contract.primary_site_name || contract.workLocationNote || contract.work_location_note || '—'],
    ['Payment terms', contract.paymentTermsOverride || contract.payment_terms_override || client.paymentTerms || client.payment_terms || 'As agreed'],
    ['Timesheet approval', contract.timesheetApproval || contract.timesheet_approval ? 'Required' : 'Not required'],
    ['Monthly value', contract.monthlyValue || contract.monthly_value
      ? `${moneyText(contract.monthlyValue || contract.monthly_value)} ${contract.currency || 'AED'}`
      : '—'],
    ['Renewal notice', `${contract.renewalNoticeDays ?? contract.renewal_notice_days ?? 90} days`],
  ];
  doc.font('Helvetica').fontSize(10);
  for (const [label, value] of terms) {
    if (y > 720) {
      drawFooter(doc, 'EGBE Group supply agreement summary. Generated from live contract data.');
      doc.addPage();
      y = drawHeader(doc, { title: 'Supply Agreement (cont.)', number: contract.reference || '' });
    }
    doc.fillColor(MUTED).text(label, 48, y, { width: 160 });
    doc.fillColor(INK).text(String(value || '—'), 220, y, { width: 320 });
    y += 16;
  }

  y += 12;
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(11).text('Rate card', 48, y);
  y += 18;
  const columns = [
    { label: 'Trade', width: 140 },
    { label: 'From', width: 70 },
    { label: 'Bill', width: 70, align: 'right' },
    { label: 'OT', width: 70, align: 'right' },
    { label: 'Pay', width: 70, align: 'right' },
    { label: 'Pay OT', width: 72, align: 'right' },
  ];
  y = tableHeader(doc, y, columns);
  doc.font('Helvetica').fontSize(9).fillColor(INK);
  if (!rates.length) {
    doc.fillColor(MUTED).text('No rate cards on this contract.', 52, y);
    y += 20;
  }
  for (const rate of rates) {
    if (y > 700) {
      drawFooter(doc, 'EGBE Group supply agreement summary. Generated from live contract data.');
      doc.addPage();
      y = drawHeader(doc, { title: 'Supply Agreement (cont.)', number: contract.reference || '' });
      y = tableHeader(doc, y, columns);
      doc.font('Helvetica').fontSize(9).fillColor(INK);
    }
    doc.text(String(rate.trade || ''), 52, y, { width: 136 });
    doc.text(String(rate.effectiveFrom || rate.effective_from || ''), 192, y, { width: 70 });
    doc.text(moneyCell(rate.billNormal || rate.bill_normal), 262, y, { width: 70, align: 'right' });
    doc.text(moneyCell(rate.billOt || rate.bill_ot), 332, y, { width: 70, align: 'right' });
    doc.text(moneyCell(rate.payNormal || rate.pay_normal), 402, y, { width: 70, align: 'right' });
    doc.text(moneyCell(rate.payOt || rate.pay_ot), 472, y, { width: 72, align: 'right' });
    y += 18;
  }

  y = Math.max(y + 28, 620);
  if (y > 700) {
    drawFooter(doc, 'EGBE Group supply agreement summary. Generated from live contract data.');
    doc.addPage();
    y = 80;
  }
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('CLIENT SIGNATURE', 48, y);
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text('EGBE SIGNATURE', 300, y);
  y += 28;
  doc.moveTo(48, y).lineTo(230, y).strokeColor(LINE).stroke();
  doc.moveTo(300, y).lineTo(520, y).strokeColor(LINE).stroke();
  y += 8;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text(contract.clientSignatory || client.ownerName || client.owner_name || 'Authorised signatory', 48, y, { width: 180 })
    .text(contract.egbeSignatory || 'Authorised signatory', 300, y, { width: 180 });
  y += 24;
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text('This summary is generated from the live contract record in EGBE HR. A separately uploaded signed PDF may also be held on the client file.', 48, y, { width: 500 });

  drawFooter(doc, 'EGBE Group supply agreement summary. Generated from live contract data. Amounts are in AED unless stated.');
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
}

function letterContactLine(company) {
  return [company.address, company.contact || [company.phone, company.email].filter(Boolean).join(' · '), company.website]
    .filter(Boolean)
    .join('  |  ');
}

function drawLetterhead(doc, company) {
  const brand = resolveCompany(company);
  const logo = findLogo();
  const top = 32;
  if (logo) {
    try {
      doc.image(logo, 50, top, { fit: [34, 34] });
    } catch {
      drawBrandMark(doc, 50, top, 34);
    }
  } else {
    drawBrandMark(doc, 50, top, 34);
  }
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(13).text(brand.legal || brand.name, 94, top + 1, { width: 430 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
    .text(letterContactLine(brand), 94, top + 18, { width: 430 });
  doc.rect(50, top + 40, 495, 2.5).fill(GREEN);
  doc.rect(50, top + 42.5, 96, 1.5).fill(GOLD);
  return top + 52;
}

function writePara(doc, text, y, opts = {}) {
  if (!text) return y;
  doc.fillColor(opts.color || INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 9)
    .text(String(text), 50, y, {
      width: 495,
      align: opts.align || 'justify',
      lineGap: opts.lineGap ?? 1,
    });
  return doc.y + (opts.gap ?? 5);
}

/**
 * One-page A4 Experience / NOC / Salary certificates matching HR template spec.
 * Throws Error with code LETTER_OVERFLOW if content does not fit one page.
 */
export async function buildLetterPdf(payload) {
  const type = String(payload.type || 'experience');
  const titles = {
    salary: 'SALARY CERTIFICATE',
    noc: 'NO OBJECTION CERTIFICATE',
    experience: 'EXPERIENCE LETTER',
    other: 'EMPLOYMENT LETTER',
  };
  const title = titles[type] || 'EMPLOYMENT LETTER';
  const company = resolveCompany(payload.company);
  const fields = payload.fields || {};
  const worker = payload.worker || {};
  const issuedAt = fields.issue_date || payload.issuedAt || new Date().toISOString().slice(0, 10);
  const docNo = fields.document_number || payload.number || '';
  const name = fields.employee_full_name || worker.name || 'the employee';
  const empId = fields.employee_id || worker.employeeId || '';
  const job = fields.job_title || worker.trade || 'Staff';
  const dept = fields.department || worker.department || 'Operations';
  const joining = fields.joining_date || worker.joiningDate || '';
  const currency = fields.currency || 'AED';
  const roleLine = job && dept
    ? ` as ${job} in the ${dept} department`
    : job
      ? ` as ${job}`
      : dept
        ? ` in the ${dept} department`
        : '';

  function drawFactsTable(doc, rows, startY, size) {
    let yPos = startY;
    doc.rect(50, yPos, 495, 16).fill('#eef6ea');
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5)
      .text('Particulars', 56, yPos + 4, { width: 180 })
      .text('Details', 240, yPos + 4, { width: 295 });
    yPos += 18;
    for (const [label, value] of rows) {
      if (value === '' || value == null) continue;
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(size - 0.5)
        .text(label, 56, yPos, { width: 180 });
      doc.font('Helvetica').text(String(value), 240, yPos, { width: 295 });
      yPos += Math.max(14, doc.heightOfString(String(value), { width: 295 }) + 4);
    }
    return yPos + 4;
  }

  async function render(fontSize, gaps) {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true, autoFirstPage: true });
    const buffers = [];
    doc.on('data', (chunk) => buffers.push(chunk));
    let pages = 1;
    doc.on('pageAdded', () => { pages += 1; });

    let y = drawLetterhead(doc, company);
    y = writePara(doc, title, y + 2, { bold: true, size: Math.max(11, fontSize + 3), align: 'center', gap: gaps.title, color: GREEN_DEEP });

    const meta = [
      docNo ? `Document No.: ${docNo}` : '',
      `Date of Issue: ${issuedAt}`,
    ].filter(Boolean).join('     ');
    y = writePara(doc, meta, y, { size: fontSize - 0.5, align: 'left', gap: gaps.meta, color: MUTED });
    y = writePara(doc, 'TO WHOM IT MAY CONCERN', y, { bold: true, size: fontSize + 0.5, align: 'center', gap: gaps.meta });

    if (type === 'experience') {
      const end = fields.last_working_date || '';
      const former = Boolean(end);
      const verb = former ? 'was employed' : 'is employed';
      const period = former
        ? `from ${joining || '—'} to ${end}`
        : `from ${joining || '—'} to present`;
      y = writePara(
        doc,
        `This is to certify that ${name}${empId ? ` (Employee ID: ${empId})` : ''} ${verb} with ${company.legal}${roleLine} ${period}.`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = drawFactsTable(doc, [
        ['Employee name', name],
        ['Employee ID', empId || '—'],
        ['Job title', job || '—'],
        ['Department', dept || '—'],
        ['Employment period', period],
        ['Status', fields.employment_status || (former ? 'Former employee' : 'Currently employed')],
      ], y, fontSize);
      y = writePara(doc, 'Principal duties and responsibilities:', y, { bold: true, size: fontSize, gap: gaps.tight });
      y = writePara(doc, fields.job_responsibilities || `Duties of ${job || 'the role'} as assigned.`, y, { size: fontSize, gap: gaps.body });
      y = writePara(
        doc,
        `During their employment, ${name} carried out the assigned responsibilities in accordance with the requirements of the position.${fields.performance_remark ? ` ${fields.performance_remark}` : ''}`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(
        doc,
        'This letter is issued at the employee\'s request for whatever lawful and legitimate purpose it may serve. The information stated above is based on the employment records maintained by the company.',
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(
        doc,
        `We thank ${name} for their services and wish them success in their future professional endeavors.`,
        y,
        { size: fontSize, gap: gaps.sign },
      );
    } else if (type === 'noc') {
      y = writePara(
        doc,
        `This is to certify that ${name}${empId ? ` (Employee ID: ${empId})` : ''} is employed with ${company.legal}${roleLine}. The employee has been associated with the organization since ${joining || '—'}. Their current employment status is ${fields.employment_status || worker.employmentStatus || 'Currently employed'}.`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(
        doc,
        'At the employee\'s request, the company hereby confirms that it has no objection to the employee\'s stated request for the following purpose:',
        y,
        { size: fontSize, gap: gaps.tight },
      );
      y = drawFactsTable(doc, [
        ['Purpose', fields.noc_purpose || '—'],
        ['Recipient organization', fields.recipient_organization || '—'],
        ['Relevant details', fields.request_details || '—'],
        ['Validity', fields.validity_period || '—'],
        ['Employment status', fields.employment_status || worker.employmentStatus || 'Currently employed'],
      ], y, fontSize);
      if (fields.conditions) {
        y = writePara(doc, fields.conditions, y, { size: fontSize, gap: gaps.body });
      } else {
        y += gaps.tight;
      }
      y = writePara(
        doc,
        'This certificate is issued solely for the purpose stated above and for submission to the concerned organization, where applicable. It is based on the information available in the company\'s records and is subject to the terms of the employee\'s employment agreement and applicable company policies.',
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(
        doc,
        'For verification, the recipient may contact the company through its official contact details stated above.',
        y,
        { size: fontSize, gap: gaps.sign },
      );
    } else if (type === 'other') {
      y = writePara(
        doc,
        `This is to certify that ${name}${empId ? ` (Employee ID: ${empId})` : ''} is associated with ${company.legal}${roleLine}. The employee joined the organization on ${joining || '—'} and is currently recorded as ${fields.employment_status || 'Currently employed'}.`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = drawFactsTable(doc, [
        ['Subject', fields.letter_subject || 'Employment confirmation'],
        ['Employee name', name],
        ['Employee ID', empId || '—'],
        ['Job title', job || '—'],
        ['Department', dept || '—'],
        ['Joining date', joining || '—'],
        ['Employment status', fields.employment_status || 'Currently employed'],
        ['Recipient', fields.recipient_organization || '—'],
      ], y, fontSize);
      if (fields.letter_body || fields.request_details) {
        y = writePara(doc, fields.letter_body || fields.request_details, y, { size: fontSize, gap: gaps.body });
      }
      y = writePara(
        doc,
        'This letter is issued upon the employee\'s request for official purposes. The information stated above is based on the company\'s employment records as of the issue date.',
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(doc, 'For verification, please contact the company using its official contact details.', y, { size: fontSize, gap: gaps.sign });
    } else {
      y = writePara(
        doc,
        `This is to certify that ${name}${empId ? ` (Employee ID: ${empId})` : ''} is currently employed with ${company.legal}${roleLine}. The employee joined the organization on ${joining || '—'} and is currently recorded as ${fields.employment_status || 'Currently employed'}.`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(doc, 'As per the company\'s approved payroll records, the employee\'s salary is as follows:', y, { size: fontSize, gap: gaps.tight });

      const rows = [
        ['Basic Salary', fields.basic_salary],
        ['House Rent Allowance', fields.house_rent_allowance],
        ['Medical Allowance', fields.medical_allowance],
        ['Transport Allowance', fields.transport_allowance],
        ['Other Allowances', fields.other_allowances],
        ['Gross Monthly Salary', fields.gross_salary, true],
      ];
      if (fields.show_deductions || money(fields.total_deductions) > 0) {
        rows.push(['Total Deductions', fields.total_deductions]);
        rows.push(['Net Monthly Salary', fields.net_salary, true]);
      }

      doc.rect(50, y, 495, 16).fill('#eef6ea');
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5)
        .text('Salary Component', 56, y + 4, { width: 280 })
        .text(`Amount (${currency})`, 340, y + 4, { width: 195, align: 'right' });
      y += 18;
      for (const [label, amount, strong] of rows) {
        if (amount === '' || amount == null) continue;
        doc.fillColor(INK).font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize - 0.5)
          .text(label, 56, y, { width: 280 })
          .text(moneyText(amount), 340, y, { width: 195, align: 'right' });
        y += 12;
      }
      y += 4;
      if (fields.salary_in_words) {
        y = writePara(doc, `Salary in Words: ${fields.salary_in_words}`, y, { size: fontSize, gap: gaps.tight });
      }
      if (fields.salary_effective_date) {
        y = writePara(doc, `Salary Effective From: ${fields.salary_effective_date}`, y, { size: fontSize, gap: gaps.body });
      }
      const purpose = fields.certificate_purpose || 'official purposes';
      const recipient = fields.recipient_organization
        ? ` and, where specified, for submission to ${fields.recipient_organization}`
        : '';
      y = writePara(
        doc,
        `This certificate is issued upon the employee's request for ${purpose}${recipient}. The figures stated above reflect the company's payroll records as of the issue date and do not constitute a guarantee of future salary, continued employment, or any additional financial commitment by the company.`,
        y,
        { size: fontSize, gap: gaps.body },
      );
      y = writePara(doc, 'For verification, please contact the company using its official contact details.', y, { size: fontSize, gap: gaps.sign });
    }

    const footerY = doc.page.height - 40;
    const sigBlock = 78;
    if (y > footerY - sigBlock) {
      pages = Math.max(pages, 2);
    } else {
      y = writePara(doc, 'Sincerely,', y, { size: fontSize, gap: 14 });
      const sigName = fields.authorized_person_name || company.defaultSignatoryName || 'Authorised Human Resources';
      const sigTitle = fields.authorized_person_designation || company.defaultSignatoryTitle || '';
      y = writePara(doc, sigName, y, { bold: true, size: fontSize, gap: 2 });
      if (sigTitle) y = writePara(doc, sigTitle, y, { size: fontSize - 0.5, gap: 2, color: MUTED });
      y = writePara(doc, `For and on behalf of ${company.legal}`, y, { size: fontSize - 0.5, gap: 12, color: MUTED });
      doc.fillColor(MUTED).font('Helvetica').fontSize(8)
        .text('Authorized Signature: ____________________', 50, y, { lineBreak: false })
        .text('Company Stamp', 320, y, { lineBreak: false });
    }

    // Footer sits in the margin band — temporarily clear bottom margin so PDFKit
    // does not auto-add a blank second page while drawing it.
    doc.switchToPage(0);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.moveTo(50, footerY).lineTo(545, footerY).strokeColor(LINE).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(7)
      .text(`${company.legal} · Official ${title} · Generated by EGBE HR`, 50, footerY + 6, {
        width: 495,
        align: 'center',
        lineBreak: false,
      });
    doc.page.margins.bottom = bottomMargin;

    const range = doc.bufferedPageRange();
    pages = Math.max(pages, range.count || 1);
    doc.end();
    const buffer = await new Promise((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);
    });
    return { buffer, pages };
  }

  const attempts = [
    { fontSize: 9.5, gaps: { title: 6, meta: 7, body: 6, tight: 3, sign: 10 } },
    { fontSize: 9, gaps: { title: 5, meta: 6, body: 5, tight: 2, sign: 8 } },
    { fontSize: 8.5, gaps: { title: 4, meta: 5, body: 4, tight: 2, sign: 6 } },
  ];
  let last;
  for (const attempt of attempts) {
    last = await render(attempt.fontSize, attempt.gaps);
    if (last.pages <= 1) return last.buffer;
  }
  const err = new Error(
    'This letter does not fit on one A4 page. Shorten job responsibilities, NOC details, or conditions, then preview again.',
  );
  err.code = 'LETTER_OVERFLOW';
  throw err;
}

export function sendPdf(res, buffer, { filename, download = false }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
  );
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
}
