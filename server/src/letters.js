import { query } from './db.js';
import { money, moneyText } from './settings.js';

export const LETTER_TEMPLATE_VERSION = 'v1';

const PREFIX = { salary: 'SAL', noc: 'NOC', experience: 'EXP', other: 'LTR' };

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function chunkToWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${chunkToWords(n % 100)}` : ''}`;
}

export function amountInWords(value, currency = 'AED') {
  const amount = Math.round(money(value) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0) return '';
  const whole = Math.floor(amount);
  const fils = Math.round((amount - whole) * 100);
  if (whole === 0 && fils === 0) return `${currency} Zero Only`;
  const parts = [];
  let n = whole;
  const billions = Math.floor(n / 1_000_000_000);
  n %= 1_000_000_000;
  const millions = Math.floor(n / 1_000_000);
  n %= 1_000_000;
  const thousands = Math.floor(n / 1000);
  n %= 1000;
  if (billions) parts.push(`${chunkToWords(billions)} Billion`);
  if (millions) parts.push(`${chunkToWords(millions)} Million`);
  if (thousands) parts.push(`${chunkToWords(thousands)} Thousand`);
  if (n) parts.push(chunkToWords(n));
  let text = parts.join(' ') || 'Zero';
  if (fils) text += ` and ${chunkToWords(fils)} Fils`;
  return `${currency} ${text} Only`;
}

export async function nextLetterDocumentNumber(type) {
  const prefix = PREFIX[type] || 'LTR';
  const year = new Date().getFullYear();
  await query(
    `INSERT INTO letter_doc_counters (prefix, year, last_seq) VALUES ($1, $2, 0)
     ON CONFLICT (prefix, year) DO NOTHING`,
    [prefix, year],
  );
  const updated = await query(
    `UPDATE letter_doc_counters SET last_seq = last_seq + 1
     WHERE prefix = $1 AND year = $2
     RETURNING last_seq`,
    [prefix, year],
  );
  const seq = String(updated.rows[0].last_seq).padStart(5, '0');
  return `${prefix}-${year}-${seq}`;
}

export function employmentStatusOf(contract = {}, today = new Date().toISOString().slice(0, 10)) {
  const end = String(contract.contractEnd || contract.lastDay || '').trim();
  if (end && end < today) return 'Former employee';
  return 'Currently employed';
}

export function buildLetterPrefill(row, company, settings = {}) {
  const identity = row.identity || {};
  const contract = row.contract || {};
  const pay = row.pay || {};
  const immigration = row.immigration || {};
  const today = new Date().toISOString().slice(0, 10);
  const status = employmentStatusOf(contract, today);
  const basic = money(pay.basic);
  const housing = money(pay.allowHousing);
  const transport = money(pay.allowTransport);
  const food = money(pay.allowFood);
  const other = money(pay.allowOther);
  const gross = basic + housing + transport + food + other;
  const existing = row.fields && typeof row.fields === 'object' ? row.fields : {};

  const jobTitle = identity.trade || identity.designation || 'Staff';
  const department = contract.division || identity.department || 'Operations';
  const skills = String(identity.skills || row.skills || '').trim();
  const defaultDuties = skills
    || `Perform the assigned duties of ${jobTitle} as directed by the line manager and in accordance with company policies.`;

  return {
    employee_full_name: row.worker_name || '',
    employee_id: pay.wpsId || `W-${row.worker_id}`,
    job_title: jobTitle,
    department,
    joining_date: contract.contractStart || '',
    last_working_date: contract.contractEnd || contract.lastDay || '',
    employment_status: status,
    issue_date: today,
    document_number: row.document_number || '',
    authorized_person_name: settings.defaultSignatoryName || company.defaultSignatoryName || '',
    authorized_person_designation: settings.defaultSignatoryTitle || company.defaultSignatoryTitle || 'Authorised Human Resources',
    job_responsibilities: defaultDuties,
    performance_remark: '',
    noc_purpose: '',
    recipient_organization: '',
    request_details: row.note || '',
    validity_period: '',
    conditions: '',
    letter_subject: row.note || 'Employment confirmation',
    letter_body: '',
    certificate_purpose: row.note || '',
    salary_effective_date: today.slice(0, 7),
    currency: 'AED',
    basic_salary: basic > 0 ? moneyText(basic) : '',
    house_rent_allowance: housing > 0 ? moneyText(housing) : '',
    medical_allowance: '',
    transport_allowance: transport > 0 ? moneyText(transport) : '',
    other_allowances: (food + other) > 0 ? moneyText(food + other) : '',
    allowFood: food > 0 ? moneyText(food) : '',
    allowOther: other > 0 ? moneyText(other) : '',
    gross_salary: gross > 0 ? moneyText(gross) : '',
    total_deductions: '',
    net_salary: gross > 0 ? moneyText(gross) : '',
    salary_in_words: gross > 0 ? amountInWords(gross) : '',
    show_deductions: false,
    payBasis: pay.payBasis || 'monthly',
    passportNo: immigration.passportNo || immigration.passport || '',
    ...existing,
  };
}

export function validateLetterFields(type, fields = {}) {
  const errors = [];
  const require = (key, label) => {
    if (!String(fields[key] || '').trim()) errors.push(`${label} is required.`);
  };

  require('employee_full_name', 'Employee full name');
  require('job_title', 'Job title');
  require('joining_date', 'Joining date');
  require('issue_date', 'Issue date');
  require('authorized_person_name', 'Authorized signatory name');
  require('authorized_person_designation', 'Signatory designation');
  if (!String(fields.department || '').trim()) {
    fields.department = 'Operations';
  }

  if (type === 'experience') {
    if (!String(fields.job_responsibilities || '').trim()) {
      fields.job_responsibilities = `Perform the assigned duties of ${fields.job_title || 'the role'} as directed by the line manager.`;
    }
    const status = employmentStatusOf({
      contractEnd: fields.last_working_date,
    }, fields.issue_date || new Date().toISOString().slice(0, 10));
    if (status === 'Former employee' || fields.last_working_date) {
      require('last_working_date', 'Last working date');
    }
    if (fields.joining_date && fields.last_working_date && fields.last_working_date < fields.joining_date) {
      errors.push('Last working date cannot be earlier than joining date.');
    }
  }

  if (type === 'noc') {
    require('noc_purpose', 'NOC purpose');
    require('employment_status', 'Employment status');
  }

  if (type === 'other') {
    require('letter_subject', 'Letter subject');
    require('employment_status', 'Employment status');
  }

  if (type === 'salary') {
    require('certificate_purpose', 'Certificate purpose');
    require('employment_status', 'Employment status');
    require('salary_effective_date', 'Salary effective date');
    require('basic_salary', 'Basic salary');
    require('gross_salary', 'Gross salary');
    const basic = money(fields.basic_salary);
    const housing = money(fields.house_rent_allowance);
    const medical = money(fields.medical_allowance);
    const transport = money(fields.transport_allowance);
    const other = money(fields.other_allowances);
    const gross = money(fields.gross_salary);
    const expected = basic + housing + medical + transport + other;
    if (basic <= 0) errors.push('Basic salary must be set for a salary certificate.');
    if (gross > 0 && expected > 0 && Math.abs(gross - expected) > 0.05) {
      errors.push('Gross salary must equal basic plus listed allowances.');
    }
    if (fields.show_deductions || money(fields.total_deductions) > 0) {
      require('net_salary', 'Net salary');
      const net = money(fields.net_salary);
      const deductions = money(fields.total_deductions);
      if (Math.abs((gross - deductions) - net) > 0.05) {
        errors.push('Net salary must equal gross minus deductions.');
      }
    }
  }

  return errors;
}

export function letterPayloadFromRow(row, fields, company) {
  return {
    id: row.id,
    type: row.type,
    number: fields.document_number || row.document_number || '',
    issuedAt: fields.issue_date || new Date().toISOString().slice(0, 10),
    company,
    templateVersion: LETTER_TEMPLATE_VERSION,
    fields,
    worker: {
      name: fields.employee_full_name || row.worker_name,
      employeeId: fields.employee_id || '',
      trade: fields.job_title || '',
      department: fields.department || '',
      joiningDate: fields.joining_date || '',
      lastWorkingDate: fields.last_working_date || '',
      employmentStatus: fields.employment_status || '',
      passportNo: fields.passportNo || '',
      basic: fields.basic_salary || '',
      payBasis: fields.payBasis || 'monthly',
    },
  };
}
