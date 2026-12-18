// Turns raw database / runtime errors into sentences a non-technical user can act on.
// The original error is still logged on the server for debugging.

const TABLE_NOUNS = {
  clients: ['client', 'clients'],
  client_users: ['client login', 'client logins'],
  client_requests: ['client request', 'client requests'],
  invoices: ['invoice', 'invoices'],
  invoice_lines: ['invoice line', 'invoice lines'],
  payments: ['payment', 'payments'],
  workers: ['employee', 'employees'],
  staff: ['staff member', 'staff members'],
  users: ['user', 'users'],
  sites: ['site', 'sites'],
  shifts: ['shift', 'shifts'],
  timesheets: ['timesheet', 'timesheets'],
  timesheet_entries: ['timesheet entry', 'timesheet entries'],
  attendance: ['attendance record', 'attendance records'],
  payroll_runs: ['payroll run', 'payroll runs'],
  payslips: ['payslip', 'payslips'],
  contracts: ['contract', 'contracts'],
  job_orders: ['job order', 'job orders'],
  vacancies: ['vacancy', 'vacancies'],
  candidates: ['candidate', 'candidates'],
  applications: ['application', 'applications'],
  submissions: ['candidate submission', 'candidate submissions'],
  interviews: ['interview', 'interviews'],
  placements: ['placement', 'placements'],
  letters: ['letter', 'letters'],
  leave_requests: ['leave request', 'leave requests'],
  advances: ['advance', 'advances'],
  deductions: ['deduction', 'deductions'],
  expenses: ['expense', 'expenses'],
  documents: ['document', 'documents'],
  announcements: ['announcement', 'announcements'],
};

function nounFor(table, plural = false) {
  const key = String(table || '').toLowerCase();
  const known = TABLE_NOUNS[key];
  if (known) return plural ? known[1] : known[0];
  // Fall back to a readable version of the table name: recruitment_requests -> recruitment requests.
  let words = key.replace(/^hr_/, '').replace(/_/g, ' ').trim() || 'record';
  if (!plural) words = words.replace(/ies$/, 'y').replace(/s$/, '');
  return words;
}

function fieldLabel(column) {
  const raw = String(column || '').split('.').pop().replace(/[`'"]/g, '');
  const clean = raw.replace(/_id$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  if (!clean || clean === 'primary') return 'value';
  return clean;
}

function capitalise(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

const TECHNICAL = /`|ER_[A-Z_]+|SQL|sqlMessage|errno|ECONN|ETIMEDOUT|EPIPE|PROTOCOL_|constraint|Cannot read propert|is not a function|is not defined|undefined|null value|Unexpected token|stack|TypeError|ReferenceError/i;

/** Returns { status, message } suited for sending to the browser. */
export function friendlyError(error, fallbackStatus = 500) {
  const code = error?.code || '';
  const errno = Number(error?.errno || 0);
  const raw = String(error?.sqlMessage || error?.message || '');

  // Body parser problems (express.json).
  if (error?.type === 'entity.too.large' || error?.status === 413) {
    return { status: 413, message: 'The file or form is too large to upload. Please use a smaller file (under 8 MB).' };
  }
  if (error?.type === 'entity.parse.failed') {
    return { status: 400, message: 'The form could not be read. Please refresh the page and try again.' };
  }

  // Deleting something other records still point to.
  if (errno === 1451 || code === 'ER_ROW_IS_REFERENCED_2' || code === 'ER_ROW_IS_REFERENCED') {
    const child = raw.match(/fails \(`[^`]+`\.`([^`]+)`/)?.[1];
    const parent = raw.match(/REFERENCES `([^`]+)`/)?.[1];
    const thing = parent ? `this ${nounFor(parent)}` : 'this record';
    const linked = child ? nounFor(child, true) : 'other records';
    return {
      status: 409,
      message: `${capitalise(thing)} can't be deleted or changed because it is still linked to ${linked}. Remove or reassign those ${linked} first.`,
    };
  }
  // Saving something that points at a record which does not exist (any more).
  if (errno === 1452 || code === 'ER_NO_REFERENCED_ROW_2' || code === 'ER_NO_REFERENCED_ROW') {
    const parent = raw.match(/REFERENCES `([^`]+)`/)?.[1];
    const thing = parent ? `selected ${nounFor(parent)}` : 'selected item';
    return {
      status: 400,
      message: `The ${thing} no longer exists. Refresh the page and choose it again.`,
    };
  }
  if (errno === 1062 || code === 'ER_DUP_ENTRY') {
    const value = raw.match(/Duplicate entry '([^']*)'/)?.[1];
    const key = raw.match(/for key '([^']+)'/)?.[1];
    const field = key ? fieldLabel(key.replace(/_(unique|uniq|key|idx)$/i, '')) : 'value';
    const shown = value && value.length < 60 && !/-\d+$/.test(value) ? ` "${value}"` : '';
    return {
      status: 409,
      message: field === 'value'
        ? `This${shown} already exists. Please use a different value.`
        : `A record with this ${field}${shown} already exists. Please use a different ${field}.`,
    };
  }
  if (errno === 1406 || code === 'ER_DATA_TOO_LONG') {
    const column = raw.match(/column '([^']+)'/)?.[1];
    return { status: 400, message: `The ${fieldLabel(column)} is too long. Please shorten it and try again.` };
  }
  if (errno === 1048 || code === 'ER_BAD_NULL_ERROR' || errno === 1364 || code === 'ER_NO_DEFAULT_FOR_FIELD') {
    const column = raw.match(/(?:Column|Field) '([^']+)'/)?.[1];
    return { status: 400, message: `Please fill in the ${fieldLabel(column)}; it is required.` };
  }
  if ([1366, 1292, 1265].includes(errno) || ['ER_TRUNCATED_WRONG_VALUE_FOR_FIELD', 'ER_TRUNCATED_WRONG_VALUE', 'WARN_DATA_TRUNCATED'].includes(code)) {
    const column = raw.match(/column '([^']+)'/)?.[1];
    return { status: 400, message: `The ${fieldLabel(column)} has an invalid value. Please check it and try again.` };
  }
  if (errno === 1264 || code === 'ER_WARN_DATA_OUT_OF_RANGE') {
    const column = raw.match(/column '([^']+)'/)?.[1];
    return { status: 400, message: `The ${fieldLabel(column)} is too large. Please enter a smaller number.` };
  }
  if (errno === 1205 || errno === 1213 || code === 'ER_LOCK_WAIT_TIMEOUT' || code === 'ER_LOCK_DEADLOCK') {
    return { status: 503, message: 'The system is busy saving other changes. Please wait a moment and try again.' };
  }
  if (['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR', 'EPIPE', 'ECONNRESET'].includes(code)
    || errno === 1040 || errno === 2002 || errno === 2013) {
    return { status: 503, message: "We can't reach the database right now. Please try again in a minute." };
  }
  if (errno === 1146 || errno === 1054 || code === 'ER_NO_SUCH_TABLE' || code === 'ER_BAD_FIELD_ERROR' || code === 'ER_PARSE_ERROR') {
    return { status: 500, message: 'The system needs an update before this can be saved. Please contact your administrator.' };
  }

  const status = Number(error?.status) >= 400 && Number(error?.status) < 600 ? Number(error.status) : fallbackStatus;
  if (raw && !TECHNICAL.test(raw)) return { status, message: raw };
  return {
    status,
    message: status >= 500
      ? 'Something went wrong on our side. Please try again; if it keeps happening, contact your administrator.'
      : 'That request could not be completed. Please check the form and try again.',
  };
}
