/**
 * EGBE HR — System flow overview (2 pages).
 * Run: node scripts/generate-flow-overview-pdf.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../docs/EGBE-HR-System-Flows.pdf');
const LOGO = path.resolve(__dirname, '../assets/egbe-logo.png');

const GREEN = '#1c7a35';
const GREEN_DEEP = '#0f4a22';
const GOLD = '#f0b501';
const GOLD_DARK = '#d89400';
const INK = '#12281a';
const MUTED = '#5a6a5f';
const PAPER = '#f3f6f1';
const LINE = '#b7cbb4';
const WHITE = '#ffffff';

fs.mkdirSync(path.dirname(OUT), { recursive: true });

const doc = new PDFDocument({
  size: 'A4',
  margins: { top: 36, bottom: 36, left: 36, right: 36 },
  info: {
    Title: 'EGBE HR — System Flows',
    Author: 'EGBE Group',
    Subject: 'End-to-end if/then flow overview',
  },
});
const stream = fs.createWriteStream(OUT);
doc.pipe(stream);

const pageW = doc.page.width;
const pageH = doc.page.height;
const left = 36;
const right = pageW - 36;
const contentW = right - left;

function header(pageLabel) {
  doc.rect(0, 0, pageW, 58).fill(GREEN_DEEP);
  doc.rect(0, 58, pageW, 4).fill(GOLD);
  if (fs.existsSync(LOGO)) {
    try {
      doc.image(LOGO, left, 10, { height: 38 });
    } catch { /* ignore */ }
  }
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(14)
    .text('EGBE GROUP', left + 52, 14, { width: contentW - 52 });
  doc.fillColor(GOLD).font('Helvetica').fontSize(9)
    .text('HR · Workforce · Payroll · Client billing', left + 52, 32);
  doc.fillColor(WHITE).fontSize(8)
    .text(pageLabel, right - 120, 22, { width: 120, align: 'right' });
  doc.y = 72;
}

function footer(pageNum) {
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
    .text(
      `Confidential · EGBE Technical Services  ·  Page ${pageNum} of 2  ·  Flow overview (not a procedure manual)`,
      left,
      pageH - 28,
      { width: contentW, align: 'center' },
    );
}

function sectionTitle(title, y) {
  const top = y ?? doc.y;
  doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(10).text(title, left, top);
  const tw = doc.widthOfString(title);
  doc.moveTo(left, top + 13).lineTo(left + Math.min(tw + 8, contentW), top + 13)
    .strokeColor(GOLD).lineWidth(1.5).stroke();
  doc.y = top + 18;
  return doc.y;
}

/** Rounded process box */
function box(x, y, w, h, label, opts = {}) {
  const fill = opts.gold ? '#fdf3cd' : opts.mute ? PAPER : '#e6f5dc';
  const stroke = opts.gold ? GOLD_DARK : opts.mute ? LINE : GREEN;
  doc.roundedRect(x, y, w, h, 6).fillAndStroke(fill, stroke);
  const lines = String(label).split('\n').length;
  doc.fillColor(INK).font(opts.bold === false ? 'Helvetica' : 'Helvetica-Bold').fontSize(opts.size || 7);
  doc.text(label, x + 4, y + Math.max(3, (h / 2) - lines * 4.5), {
    width: w - 8,
    align: 'center',
    lineGap: 1,
  });
}

/** Diamond decision */
function diamond(cx, cy, s, label) {
  doc.save();
  doc.path(`M ${cx} ${cy - s} L ${cx + s} ${cy} L ${cx} ${cy + s} L ${cx - s} ${cy} Z`)
    .fillAndStroke('#fdf3cd', GOLD_DARK);
  doc.restore();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(6.2)
    .text(label, cx - s + 3, cy - 9, { width: (s * 2) - 6, align: 'center', lineGap: 0.5 });
}

function arrow(x1, y1, x2, y2, label) {
  doc.moveTo(x1, y1).lineTo(x2, y2).strokeColor(GREEN).lineWidth(1).stroke();
  // arrow head
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const ah = 5;
  doc.path(`M ${x2} ${y2}
    L ${x2 - ah * Math.cos(ang - 0.4)} ${y2 - ah * Math.sin(ang - 0.4)}
    L ${x2 - ah * Math.cos(ang + 0.4)} ${y2 - ah * Math.sin(ang + 0.4)} Z`)
    .fill(GREEN);
  if (label) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(6)
      .text(label, (x1 + x2) / 2 - 18, (y1 + y2) / 2 - 8, { width: 40, align: 'center' });
  }
}

function tinyNote(text, x, y, w) {
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.5).text(text, x, y, { width: w, lineGap: 1 });
}

// ───────────────────────── PAGE 1 ─────────────────────────
header('System flows · overview');
let y = doc.y;

doc.fillColor(INK).font('Helvetica').fontSize(8)
  .text(
    'How work moves through EGBE HR. Each chart is an if → then path: what happens when a condition is met, and what happens when it is not. Portals stay separate (Office / Worker / Client).',
    left,
    y,
    { width: contentW },
  );
y = doc.y + 6;

// Portals strip
y = sectionTitle('1 · Three portals', y);
const pw = (contentW - 16) / 3;
box(left, y, pw, 28, 'Office HR\n/hr/login — hire, roster, pay, bill', { gold: true, size: 6.5, lines: 2 });
box(left + pw + 8, y, pw, 28, 'Worker app\n/me/login — clock, hours, pay, docs', { size: 6.5, lines: 2 });
box(left + 2 * (pw + 8), y, pw, 28, 'Client portal\n/client/login — timesheets & invoices', { mute: true, size: 6.5, lines: 2 });
y += 36;

// Auth
y = sectionTitle('2 · Sign-in & accounts', y);
box(left, y, 70, 22, 'Open /hr/login', { size: 7 });
arrow(left + 70, y + 11, left + 88, y + 11);
diamond(left + 112, y + 11, 22, 'Any\nadmin?');
arrow(left + 134, y + 11, left + 152, y + 11, 'Yes');
box(left + 152, y, 78, 22, 'Create first admin\n(/hr/register)', { gold: true, size: 6.5, lines: 2 });
arrow(left + 112, y + 33, left + 112, y + 48, 'Yes');
box(left + 70, y + 48, 90, 22, 'Staff sign in\n(admin creates staff)', { size: 6.5, lines: 2 });
box(left + 175, y + 48, 95, 22, 'Forgot password\n→ SMTP code email', { mute: true, size: 6.5, lines: 2 });
arrow(left + 230, y + 11, left + 248, y + 11);
diamond(left + 278, y + 11, 22, 'SMTP\nset?');
arrow(left + 300, y + 11, left + 318, y + 11, 'Yes');
box(left + 318, y, 88, 22, 'Reset works', { size: 7 });
arrow(left + 278, y + 33, left + 278, y + 48);
box(left + 248, y + 48, 100, 22, 'No → Settings SMTP\nor .env SMTP_*', { gold: true, size: 6.5, lines: 2 });
tinyNote('Worker & client logins are created by office staff (Worker → Account / Client user). Max 2 devices per account.', left + 360, y + 48, contentW - 360);
y += 82;

// Hire
y = sectionTitle('3 · Hire → worker', y);
const hY = y;
box(left, hY, 58, 20, 'Vacancy', { gold: true });
arrow(left + 58, hY + 10, left + 72, hY + 10);
box(left + 72, hY, 58, 20, 'Publish WP');
arrow(left + 130, hY + 10, left + 144, hY + 10);
box(left + 144, hY, 58, 20, 'Apply + CV', { gold: true });
arrow(left + 202, hY + 10, left + 216, hY + 10);
box(left + 216, hY, 58, 20, 'HR Sync');
arrow(left + 274, hY + 10, left + 288, hY + 10);
diamond(left + 312, hY + 10, 20, 'CV\nOK?');
arrow(left + 332, hY + 10, left + 348, hY + 10, 'Yes');
box(left + 348, hY, 70, 20, 'Candidate+CV');
arrow(left + 312, hY + 30, left + 312, hY + 42);
box(left + 278, hY + 42, 90, 18, 'Warn · retry bridge', { mute: true, size: 6.5 });

arrow(left + 383, hY + 20, left + 383, hY + 58);
box(left, hY + 58, 55, 18, 'Screen');
arrow(left + 55, hY + 67, left + 70, hY + 67);
diamond(left + 95, hY + 67, 18, 'Hire?');
arrow(left + 113, hY + 67, left + 128, hY + 67, 'Yes');
box(left + 128, hY + 58, 70, 18, 'Convert worker', { gold: true });
arrow(left + 198, hY + 67, left + 212, hY + 67);
box(left + 212, hY + 58, 70, 18, 'Onboard docs');
arrow(left + 95, hY + 85, left + 95, hY + 98);
box(left + 55, hY + 98, 100, 18, 'No → Hold / Reject', { mute: true, size: 6.5 });
box(left + 300, hY + 58, 120, 36, 'Also: manual worker\n(no website) · OR WP\ndeleted → sync removes', { size: 6.5, lines: 3 });
y = hY + 126;

// Commercial
y = sectionTitle('4 · Client ready for labour', y);
const cY = y;
box(left, cY, 55, 18, 'Client');
arrow(left + 55, cY + 9, left + 68, cY + 9);
diamond(left + 90, cY + 9, 18, 'KYC?');
arrow(left + 108, cY + 9, left + 122, cY + 9, 'Yes');
box(left + 122, cY, 55, 18, 'Site+GPS', { gold: true });
arrow(left + 177, cY + 9, left + 190, cY + 9);
box(left + 190, cY, 55, 18, 'Contract');
arrow(left + 245, cY + 9, left + 258, cY + 9);
diamond(left + 280, cY + 9, 18, 'Rates?');
arrow(left + 298, cY + 9, left + 312, cY + 9, 'Yes');
box(left + 312, cY, 70, 18, 'Job order');
arrow(left + 90, cY + 27, left + 90, cY + 40);
box(left + 40, cY + 40, 100, 16, 'No → upload licence/TRN', { mute: true, size: 6 });
arrow(left + 280, cY + 27, left + 280, cY + 40);
box(left + 230, cY + 40, 110, 16, 'No → add rates first', { mute: true, size: 6 });
diamond(left + 420, cY + 9, 20, 'Credit\nstop?');
arrow(left + 440, cY + 9, left + 455, cY + 9, 'Yes');
box(left + 455, cY, 70, 18, 'Block assign', { gold: true, size: 6.5 });
arrow(left + 420, cY + 29, left + 420, cY + 40);
box(left + 380, cY + 40, 90, 16, 'No → place labour', { size: 6 });
y = cY + 66;

// Ops teaser on page 1 bottom
y = sectionTitle('5 · Daily ops (summary) → detail on page 2', y);
box(left, y, 70, 20, 'Roster/Shift');
arrow(left + 70, y + 10, left + 84, y + 10);
box(left + 84, y, 70, 20, 'Clock face+GPS', { gold: true });
arrow(left + 154, y + 10, left + 168, y + 10);
box(left + 168, y, 70, 20, 'Attendance');
arrow(left + 238, y + 10, left + 252, y + 10);
box(left + 252, y, 70, 20, 'Timesheet');
arrow(left + 322, y + 10, left + 336, y + 10);
box(left + 336, y, 55, 20, 'Lock');
arrow(left + 391, y + 10, left + 405, y + 10);
box(left + 405, y, 70, 20, 'Pay / Invoice', { gold: true });
footer(1);

// ───────────────────────── PAGE 2 ─────────────────────────
doc.addPage();
header('System flows · decisions');
y = 72;

y = sectionTitle('6 · Roster → clock → exceptions', y);
const oY = y;
box(left, oY, 70, 20, 'Assign shift');
arrow(left + 70, oY + 10, left + 85, oY + 10);
diamond(left + 110, oY + 10, 20, 'Worker\naccept?');
arrow(left + 130, oY + 10, left + 145, oY + 10, 'Yes');
box(left + 145, oY, 70, 20, 'Shift active', { gold: true });
arrow(left + 110, oY + 30, left + 110, oY + 42);
box(left + 55, oY + 42, 95, 16, 'No → stays pending', { mute: true, size: 6 });

box(left + 230, oY, 70, 20, 'Clock attempt');
arrow(left + 300, oY + 10, left + 315, oY + 10);
diamond(left + 340, oY + 10, 22, 'Assigned\nshift day?');
arrow(left + 362, oY + 10, left + 378, oY + 10, 'Yes');
diamond(left + 410, oY + 10, 22, 'At shift\nsite GPS?');
arrow(left + 432, oY + 10, left + 448, oY + 10, 'Yes');
box(left + 448, oY, 70, 20, 'Punch OK', { gold: true });
arrow(left + 340, oY + 32, left + 340, oY + 48);
box(left + 285, oY + 48, 110, 16, 'No → block clock', { mute: true, size: 6 });
arrow(left + 410, oY + 32, left + 410, oY + 48);
box(left + 390, oY + 48, 120, 16, 'No → wrong location', { mute: true, size: 6 });

diamond(left + 200, oY + 70, 20, 'Late vs\nsign-in?');
arrow(left + 220, oY + 70, left + 240, oY + 70, 'Late');
box(left + 240, oY + 62, 100, 18, 'Exception queue', { gold: true, size: 6.5 });
arrow(left + 340, oY + 70, left + 355, oY + 70);
diamond(left + 380, oY + 70, 18, 'HR\nOK?');
arrow(left + 398, oY + 70, left + 415, oY + 70, 'Yes');
box(left + 415, oY + 62, 70, 18, 'Accept punch');
arrow(left + 380, oY + 88, left + 380, oY + 100);
box(left + 340, oY + 100, 80, 16, 'No → reject', { mute: true, size: 6 });
arrow(left + 200, oY + 90, left + 200, oY + 100);
box(left + 145, oY + 100, 100, 16, 'On time → normal', { size: 6 });
y = oY + 126;

y = sectionTitle('7 · Hours → pay → client bill', y);
const mY = y;
box(left, mY, 60, 18, 'Approve TS');
arrow(left + 60, mY + 9, left + 74, mY + 9);
diamond(left + 96, mY + 9, 18, 'Lock?');
arrow(left + 114, mY + 9, left + 128, mY + 9, 'Yes');
box(left + 128, mY, 70, 18, 'Locked hours', { gold: true });
arrow(left + 198, mY + 9, left + 212, mY + 9);
diamond(left + 236, mY + 9, 18, 'Own /\nsupplied?');
arrow(left + 254, mY + 9, left + 270, mY + 9);
box(left + 270, mY, 55, 18, 'Payroll');
box(left + 335, mY, 55, 18, 'Payslip');
arrow(left + 236, mY + 27, left + 236, mY + 40);
box(left + 175, mY + 40, 120, 16, 'Advances? Cap % of wage', { mute: true, size: 6 });

box(left, mY + 68, 70, 18, 'Invoice draft');
arrow(left + 70, mY + 77, left + 85, mY + 77);
diamond(left + 110, mY + 77, 20, 'Rates\nexist?');
arrow(left + 130, mY + 77, left + 145, mY + 77, 'Yes');
diamond(left + 175, mY + 77, 20, '≤14\ndays?');
arrow(left + 195, mY + 77, left + 210, mY + 77, 'Yes');
diamond(left + 240, mY + 77, 22, 'Approver ≠\nrate editor?');
arrow(left + 262, mY + 77, left + 278, mY + 77, 'Yes');
box(left + 278, mY + 68, 55, 18, 'Final');
arrow(left + 333, mY + 77, left + 348, mY + 77);
box(left + 348, mY + 68, 70, 18, 'Client AR', { gold: true });
arrow(left + 110, mY + 97, left + 110, mY + 110);
box(left + 55, mY + 110, 110, 16, 'No → exclude / warn', { mute: true, size: 6 });
arrow(left + 175, mY + 97, left + 175, mY + 110);
box(left + 145, mY + 110, 100, 16, 'No → confirm late', { mute: true, size: 6 });
arrow(left + 240, mY + 97, left + 240, mY + 110);
box(left + 210, mY + 110, 120, 16, 'No → other approver', { mute: true, size: 6 });
y = mY + 136;

y = sectionTitle('8 · Website sync · letters · leave · client view', y);
const sY = y;
// Sync
box(left, sY, 70, 18, 'WP apply');
arrow(left + 70, sY + 9, left + 84, sY + 9);
box(left + 84, sY, 55, 18, 'Bridge');
arrow(left + 139, sY + 9, left + 152, sY + 9);
diamond(left + 175, sY + 9, 18, 'Still\non WP?');
arrow(left + 193, sY + 9, left + 208, sY + 9, 'Yes');
box(left + 208, sY, 70, 18, 'Upsert + CV', { gold: true });
arrow(left + 175, sY + 27, left + 175, sY + 40);
box(left + 120, sY + 40, 110, 16, 'No → prune from HR', { mute: true, size: 6 });

// Letters
box(left + 300, sY, 70, 18, 'Letter req');
arrow(left + 370, sY + 9, left + 385, sY + 9);
diamond(left + 410, sY + 9, 18, 'HR\nOK?');
arrow(left + 428, sY + 9, left + 442, sY + 9, 'Yes');
box(left + 442, sY, 70, 18, 'PDF issue', { gold: true });
arrow(left + 410, sY + 27, left + 410, sY + 40);
box(left + 370, sY + 40, 80, 16, 'No → decline', { mute: true, size: 6 });

// Leave
box(left, sY + 68, 70, 18, 'Leave ask');
arrow(left + 70, sY + 77, left + 85, sY + 77);
diamond(left + 110, sY + 77, 18, 'Approve?');
arrow(left + 128, sY + 77, left + 142, sY + 77, 'Yes');
box(left + 142, sY + 68, 70, 18, 'On calendar', { gold: true });
arrow(left + 110, sY + 95, left + 110, sY + 108);
box(left + 55, sY + 108, 90, 16, 'No → rejected', { mute: true, size: 6 });

// Client portal
box(left + 260, sY + 68, 90, 18, 'Client login');
arrow(left + 350, sY + 77, left + 365, sY + 77);
box(left + 365, sY + 68, 80, 18, 'View TS');
arrow(left + 445, sY + 77, left + 458, sY + 77);
box(left + 458, sY + 68, 70, 18, 'View invoice', { gold: true });
y = sY + 134;

y = sectionTitle('9 · End-to-end spine (all paths meet here)', y);
const spine = [
  ['Hire', true],
  ['Worker', false],
  ['Client/Site', true],
  ['Shift', false],
  ['Clock', true],
  ['Timesheet', false],
  ['Payroll', true],
  ['Invoice', false],
];
const bw = (contentW - (spine.length - 1) * 8) / spine.length;
spine.forEach(([label, gold], i) => {
  const x = left + i * (bw + 8);
  box(x, y, bw, 22, label, { gold, size: 7 });
  if (i < spine.length - 1) arrow(x + bw, y + 11, x + bw + 8, y + 11);
});
y += 34;

doc.roundedRect(left, y, contentW, 52, 8).fillAndStroke(PAPER, LINE);
doc.fillColor(GREEN_DEEP).font('Helvetica-Bold').fontSize(8)
  .text('Remember', left + 10, y + 8);
doc.fillColor(INK).font('Helvetica').fontSize(7)
  .text(
    '• Office creates staff, workers, and client users — people do not self-register (except first admin).\n'
    + '• Clock requires an accepted shift that day and GPS at that shift’s site; late punches go to exceptions.\n'
    + '• Money: lock timesheets before payroll/invoices; invoices need rates, timing rules, and a second pair of eyes.\n'
    + '• Website candidates sync both ways of truth: new WP apps appear in HR; permanently deleted WP apps are pruned on sync.',
    left + 10,
    y + 20,
    { width: contentW - 20, lineGap: 1.5 },
  );

footer(2);

doc.end();

await new Promise((resolve, reject) => {
  stream.on('finish', resolve);
  stream.on('error', reject);
});
console.log(`Wrote ${OUT}`);
