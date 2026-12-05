/**
 * Patch common list/title screens to use useT for page titles.
 * Run: node src/i18n/wire-titles.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const screensDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');

const patches = [
  {
    file: 'Clients.jsx',
    importOk: true,
    replacements: [
      ['eyebrow="Commercial"\n      title="Clients"', 'eyebrow={t(\'common.finance\')}\n      title={t(\'clients.title\')}\n      /* lede wired */'],
    ],
  },
];

function ensureUseT(src) {
  if (src.includes("from '../i18n'") || src.includes('from "../i18n"')) return src;
  if (!src.includes("from '../auth'") && !src.includes('from "../auth"')) {
    // insert after first import block line with react
    return src.replace(
      /(import .+ from 'react';\n)/,
      "$1import { useT } from '../i18n';\n",
    );
  }
  return src.replace(
    /(import \{ useAuth \} from '\.\.\/auth';\n)/,
    "$1import { useT } from '../i18n';\n",
  );
}

function ensureHook(src) {
  if (src.includes('const { t } = useT()') || src.includes('const { t,') ) return src;
  // after useAuth line or export function start
  if (src.includes('const { user } = useAuth()')) {
    return src.replace('const { user } = useAuth();', "const { user } = useAuth();\n  const { t } = useT();");
  }
  if (src.includes('const { user, signOut } = useAuth()')) {
    return src.replace('const { user, signOut } = useAuth();', "const { user, signOut } = useAuth();\n  const { t } = useT();");
  }
  return src.replace(
    /(export function \w+\([^)]*\) \{\n)/,
    '$1  const { t } = useT();\n',
  );
}

const titleMap = [
  ['Clients.jsx', [
    ['eyebrow="Commercial"', "eyebrow={t('nav.group.clients')}"],
    ['title="Clients"', "title={t('clients.title')}"],
  ]],
  ['Sites.jsx', [
    ['eyebrow="Commercial"', "eyebrow={t('nav.group.clients')}"],
    ['title="Sites"', "title={t('sites.title')}"],
  ]],
  ['Contracts.jsx', [
    ['eyebrow="Commercial"', "eyebrow={t('nav.group.clients')}"],
    ['title="Contracts"', "title={t('contracts.title')}"],
  ]],
  ['Vacancies.jsx', [
    ['eyebrow="Recruitment"', "eyebrow={t('nav.group.people')}"],
    ['title="Vacancies"', "title={t('vacancies.title')}"],
  ]],
  ['Candidates.jsx', [
    ['eyebrow="Recruitment"', "eyebrow={t('nav.group.people')}"],
    ['title="Candidates"', "title={t('candidates.title')}"],
  ]],
  ['Payslips.jsx', [
    ['eyebrow="People"', "eyebrow={t('common.people')}"],
    ['title="Payslips"', "title={t('payslips.title')}"],
  ]],
  ['JobOrders.jsx', [
    ['eyebrow="Operations"', "eyebrow={t('common.operations')}"],
    ['title="Job orders"', "title={t('jobOrders.title')}"],
  ]],
  ['Attendance.jsx', [
    ['eyebrow="People"', "eyebrow={t('common.people')}"],
    ['title="Attendance"', "title={t('attendance.title')}"],
  ]],
  ['Shifts.jsx', [
    ['eyebrow="Operations"', "eyebrow={t('common.operations')}"],
    ['title="Shifts"', "title={t('shifts.title')}"],
  ]],
  ['Timesheets.jsx', [
    ['eyebrow="Attendance"', "eyebrow={t('nav.attendance')}"],
    ['title="Timesheets"', "title={t('timesheets.title')}"],
  ]],
  ['Onboarding.jsx', [['<h1>Onboarding</h1>', '<h1>{t(\'onboarding.title\')}</h1>']]],
  ['Announcements.jsx', [['<h1>Announcements</h1>', '<h1>{t(\'announcements.title\')}</h1>']]],
  ['Leave.jsx', [['<h1>Leave</h1>', '<h1>{t(\'leave.title\')}</h1>']]],
  ['Letters.jsx', [['<h1>Letters</h1>', '<h1>{t(\'letters.title\')}</h1>']]],
  ['Requests.jsx', [['<h1>Profile requests</h1>', '<h1>{t(\'requests.title\')}</h1>']]],
  ['Invoices.jsx', [['<h1>Invoices</h1>', '<h1>{t(\'invoices.title\')}</h1>']]],
  ['Reports.jsx', [['<h1>Attendance reports</h1>', '<h1>{t(\'reports.title\')}</h1>']]],
];

let changed = 0;
for (const [file, reps] of titleMap) {
  const full = path.join(screensDir, file);
  if (!fs.existsSync(full)) continue;
  let src = fs.readFileSync(full, 'utf8');
  const before = src;
  src = ensureUseT(src);
  src = ensureHook(src);
  for (const [from, to] of reps) {
    if (src.includes(from)) src = src.replace(from, to);
  }
  if (src !== before) {
    fs.writeFileSync(full, src);
    changed += 1;
    console.log('patched', file);
  } else {
    console.log('skip', file);
  }
}
console.log('done', changed);
