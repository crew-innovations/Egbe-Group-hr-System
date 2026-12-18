import mysql from 'mysql2/promise';

function envFirst(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && String(value).trim() !== '') return String(value).trim();
  }
  return '';
}

function parseDatabaseUrl(raw) {
  if (!/^mysql2?:\/\//i.test(raw || '')) return {};
  try {
    const url = new URL(raw.replace(/^mysql2:/i, 'mysql:'));
    return {
      host: url.hostname,
      port: url.port ? Number(url.port) : undefined,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    };
  } catch {
    return {};
  }
}

function connectionSettings() {
  const fromUrl = parseDatabaseUrl(process.env.DATABASE_URL);
  let host = envFirst('DB_HOST', 'MYSQL_HOST') || fromUrl.host || '127.0.0.1';
  if (/^(localhost|::1|\[::1\])$/i.test(host)) host = '127.0.0.1';
  const settings = {
    host,
    port: Number(envFirst('DB_PORT', 'MYSQL_PORT')) || fromUrl.port || 3306,
    user: envFirst('DB_USER', 'MYSQL_USER') || fromUrl.user || undefined,
    password: envFirst('DB_PASSWORD', 'MYSQL_PASSWORD') || fromUrl.password || undefined,
    database: envFirst('DB_NAME', 'MYSQL_DATABASE') || fromUrl.database || undefined,
  };
  if (/^(1|true|yes)$/i.test(envFirst('DB_SSL', 'MYSQL_SSL'))) {
    settings.ssl = { rejectUnauthorized: false };
  }
  return settings;
}

function typeCast(field, next) {
  if (field.type === 'TINY' && field.length === 1) {
    const value = field.string();
    return value === null ? null : value !== '0';
  }
  if (field.type === 'DATETIME' || field.type === 'TIMESTAMP') {
    const value = field.string();
    if (value === null || value.startsWith('0000')) return value;
    const [date, time = '00:00:00', fraction = ''] = value.split(/[ .]/);
    return `${date}T${time}.${fraction.padEnd(3, '0').slice(0, 3)}Z`;
  }
  return next();
}

const rawPool = mysql.createPool({
  ...connectionSettings(),
  waitForConnections: true,
  connectionLimit: Number(envFirst('DB_POOL_MAX')) || 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  dateStrings: true,
  decimalNumbers: true,
  timezone: 'Z',
  typeCast,
});

const schema = `
CREATE TABLE IF NOT EXISTS workers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  identity JSON NOT NULL,
  immigration JSON NOT NULL,
  contract JSON NOT NULL,
  pay JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  role_label TEXT NOT NULL,
  caps JSON NOT NULL,
  sites JSON NOT NULL DEFAULT ('[]'),
  worker_id INT
);
CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(191) PRIMARY KEY,
  user_id INT NOT NULL,
  portal TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS placements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  status TEXT NOT NULL,
  client TEXT NOT NULL,
  site TEXT NOT NULL,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS documents (
  id VARCHAR(191) PRIMARY KEY,
  worker_id INT NOT NULL,
  type TEXT NOT NULL DEFAULT '',
  number TEXT NOT NULL DEFAULT '',
  expiry TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  versions JSON NOT NULL DEFAULT ('[]'),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE workers ADD COLUMN candidate_id INT NULL;
ALTER TABLE workers ADD COLUMN hire_type TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS onboarding_steps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  step_key VARCHAR(191) NOT NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  done_at DATETIME(3) NULL,
  done_by INT NULL,
  UNIQUE (worker_id, step_key),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS vacancies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title TEXT NOT NULL,
  trade TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
ALTER TABLE vacancies ADD COLUMN employment_type TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN salary TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN openings TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN wp_id INT NULL;
CREATE TABLE IF NOT EXISTS candidates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(191) NOT NULL UNIQUE,
  vacancy_id INT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  nationality TEXT NOT NULL DEFAULT '',
  trade TEXT NOT NULL DEFAULT '',
  visa_note TEXT NOT NULL DEFAULT '',
  cv_stored TEXT NOT NULL DEFAULT '',
  cv_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  worker_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
ALTER TABLE candidates ADD COLUMN wp_id INT NULL;
CREATE UNIQUE INDEX candidates_wp_id_unique ON candidates (wp_id);
ALTER TABLE candidates ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN education TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN experience TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN expected_salary TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN profile JSON NULL;
ALTER TABLE candidates ADD COLUMN docs JSON NOT NULL DEFAULT ('[]');
CREATE TABLE IF NOT EXISTS profile_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  fields JSON NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS letter_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  type TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE letter_requests ADD COLUMN file_stored TEXT NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN file_name TEXT NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN document_id TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS clients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  trade_licence TEXT NOT NULL DEFAULT '',
  trade_licence_expiry TEXT NOT NULL DEFAULT '',
  trn TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  sector TEXT NOT NULL DEFAULT '',
  account_manager TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '',
  credit_limit TEXT NOT NULL DEFAULT '',
  invoice_email TEXT NOT NULL DEFAULT '',
  po_required TINYINT(1) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  internal TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
ALTER TABLE clients ADD COLUMN owner_name TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN owner_id_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN contact_person TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN contact_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN registered_address TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN billing_address TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN compliance_status TEXT NOT NULL DEFAULT 'docs_pending';
CREATE TABLE IF NOT EXISTS client_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  type TEXT NOT NULL DEFAULT 'other',
  number TEXT NOT NULL DEFAULT '',
  expiry TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  uploaded_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);
CREATE INDEX client_documents_client ON client_documents (client_id);
CREATE TABLE IF NOT EXISTS sites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  lat DOUBLE NULL,
  lng DOUBLE NULL,
  radius_m INT NOT NULL DEFAULT 150,
  indoor_outdoor TEXT NOT NULL DEFAULT 'outdoor',
  induction_note TEXT NOT NULL DEFAULT '',
  supervisor_name TEXT NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS contracts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  type TEXT NOT NULL DEFAULT 'hourly',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  timesheet_approval TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);
ALTER TABLE contracts ADD COLUMN reference TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE contracts ADD COLUMN headcount INT NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN duration_days INT NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN primary_site_id INT NULL;
ALTER TABLE contracts ADD COLUMN work_location_note TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN monthly_value TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN currency TEXT NOT NULL DEFAULT 'AED';
ALTER TABLE contracts ADD COLUMN payment_terms_override TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN client_signatory TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN egbe_signatory TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN renewal_notice_days INT NOT NULL DEFAULT 90;
CREATE TABLE IF NOT EXISTS rate_cards (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contract_id INT NOT NULL,
  trade TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT NOT NULL DEFAULT '',
  bill_normal TEXT NOT NULL DEFAULT '',
  bill_ot TEXT NOT NULL DEFAULT '',
  bill_night TEXT NOT NULL DEFAULT '',
  bill_holiday TEXT NOT NULL DEFAULT '',
  pay_normal TEXT NOT NULL DEFAULT '',
  pay_ot TEXT NOT NULL DEFAULT '',
  pay_night TEXT NOT NULL DEFAULT '',
  pay_holiday TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE
);
ALTER TABLE rate_cards ADD COLUMN created_by INT NULL;
ALTER TABLE placements ADD COLUMN client_id INT NULL;
ALTER TABLE placements ADD COLUMN site_id INT NULL;
CREATE TABLE IF NOT EXISTS roster_shifts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  site_id INT NOT NULL,
  work_date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '08:00',
  end_time TEXT NOT NULL DEFAULT '17:00',
  worker_id INT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE SET NULL
);
ALTER TABLE roster_shifts ADD COLUMN pay_amount TEXT NULL;
ALTER TABLE roster_shifts ADD COLUMN paid_amount TEXT NOT NULL DEFAULT '0';
ALTER TABLE roster_shifts ADD COLUMN paid_at DATETIME(3) NULL;
ALTER TABLE roster_shifts ADD COLUMN pay_note TEXT NOT NULL DEFAULT '';
ALTER TABLE roster_shifts ADD COLUMN assignment_status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE roster_shifts ADD COLUMN reject_reason TEXT NOT NULL DEFAULT '';
UPDATE roster_shifts
SET assignment_status = 'accepted'
WHERE worker_id IS NOT NULL AND assignment_status = 'open';
CREATE TABLE IF NOT EXISTS ledger_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  party_type VARCHAR(64) NOT NULL,
  party_id INT NOT NULL,
  entry_date DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  kind VARCHAR(64) NOT NULL,
  direction TEXT NOT NULL,
  amount TEXT NOT NULL,
  balance_after TEXT NOT NULL DEFAULT '0',
  ref_type VARCHAR(64) NOT NULL DEFAULT '',
  ref_id VARCHAR(191) NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE INDEX ledger_entries_party ON ledger_entries (party_type, party_id, entry_date, id);
CREATE INDEX ledger_entries_ref ON ledger_entries (party_type, party_id, kind, ref_type, ref_id);
ALTER TABLE ledger_entries ADD COLUMN settled_amount TEXT NOT NULL DEFAULT '0';
ALTER TABLE letter_requests ADD COLUMN fields JSON NOT NULL DEFAULT ('{}');
ALTER TABLE letter_requests ADD COLUMN document_number VARCHAR(191) NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN template_version TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE letter_requests ADD COLUMN issued_snapshot JSON NULL;
CREATE INDEX letter_requests_document_number ON letter_requests (document_number);
CREATE TABLE IF NOT EXISTS letter_doc_counters (
  prefix VARCHAR(64) NOT NULL,
  year INT NOT NULL,
  last_seq INT NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, year)
);
ALTER TABLE sites ADD COLUMN outside_fence TEXT NOT NULL DEFAULT 'flag';
ALTER TABLE workers ADD COLUMN face_photo TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN face_descriptor JSON NULL;
ALTER TABLE workers ADD COLUMN clock_pin_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN privacy_accepted_at DATETIME(3) NULL;
CREATE TABLE IF NOT EXISTS punches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  site_id INT NOT NULL,
  roster_shift_id INT NULL,
  punched_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  kind TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'phone',
  face_result TEXT NOT NULL DEFAULT 'skipped',
  face_score DOUBLE NULL,
  photo_path TEXT NOT NULL DEFAULT '',
  lat DOUBLE NULL,
  lng DOUBLE NULL,
  accuracy_m DOUBLE NULL,
  inside_geofence TINYINT(1) NULL,
  exception TINYINT(1) NOT NULL DEFAULT 0,
  exception_reason TEXT NOT NULL DEFAULT '',
  decided_by INT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  work_date TEXT NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (roster_shift_id) REFERENCES roster_shifts(id) ON DELETE SET NULL
);
ALTER TABLE punches ADD COLUMN review_flag TEXT NOT NULL DEFAULT '';
ALTER TABLE punches ADD COLUMN device_fingerprint TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS timesheet_lines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  site_id INT NOT NULL,
  client_id INT NULL,
  contract_id INT NULL,
  work_date VARCHAR(32) NOT NULL,
  time_in DATETIME(3) NULL,
  time_out DATETIME(3) NULL,
  normal_hours DOUBLE NOT NULL DEFAULT 0,
  ot_hours DOUBLE NOT NULL DEFAULT 0,
  pay_rate TEXT NOT NULL DEFAULT '',
  bill_rate TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  punch_in_id INT NULL,
  punch_out_id INT NULL,
  warnings JSON NOT NULL DEFAULT ('[]'),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (worker_id, site_id, work_date),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (site_id) REFERENCES sites(id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX notifications_user_unread ON notifications (user_id, created_at);
CREATE TABLE IF NOT EXISTS nav_attention_seen (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  attention_key VARCHAR(64) NOT NULL,
  seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY nav_attention_seen_user_key (user_id, attention_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  kind TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days DOUBLE NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS payslips (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  period VARCHAR(32) NOT NULL,
  basic TEXT NOT NULL DEFAULT '0',
  allow_housing TEXT NOT NULL DEFAULT '0',
  allow_transport TEXT NOT NULL DEFAULT '0',
  allow_food TEXT NOT NULL DEFAULT '0',
  allow_other TEXT NOT NULL DEFAULT '0',
  overtime_pay TEXT NOT NULL DEFAULT '0',
  unpaid_deduction TEXT NOT NULL DEFAULT '0',
  gross TEXT NOT NULL DEFAULT '0',
  net TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'AED',
  \`lines\` JSON NOT NULL DEFAULT ('[]'),
  status TEXT NOT NULL DEFAULT 'issued',
  issued_by INT NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (worker_id, period),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS hr_settings (
  id INT PRIMARY KEY,
  data JSON NOT NULL DEFAULT ('{}'),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
ALTER TABLE timesheet_lines ADD COLUMN hour_type TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE timesheet_lines ADD COLUMN client_approved TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE timesheet_lines ADD COLUMN adjustment_of INT NULL;
ALTER TABLE timesheet_lines ADD COLUMN adjustment_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE timesheet_lines ADD COLUMN billed_invoice_id INT NULL;
CREATE INDEX idx_timesheet_lines_billed ON timesheet_lines (billed_invoice_id);
ALTER TABLE workers ADD COLUMN registered_device TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN deduction_consent_at DATETIME(3) NULL;
ALTER TABLE users ADD COLUMN client_id INT NULL;
CREATE TABLE IF NOT EXISTS advances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  amount TEXT NOT NULL,
  earned_basis TEXT NOT NULL DEFAULT '0',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  requested_by INT NULL,
  supervisor_by INT NULL,
  hr_by INT NULL,
  finance_by INT NULL,
  paid_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE advances ADD COLUMN kind TEXT NOT NULL DEFAULT 'advance';
CREATE TABLE IF NOT EXISTS deductions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  category TEXT NOT NULL,
  amount TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  carry_forward TINYINT(1) NOT NULL DEFAULT 0,
  consent_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE deductions ADD COLUMN confirmed_by INT NULL;
ALTER TABLE deductions ADD COLUMN confirmed_at DATETIME(3) NULL;
CREATE TABLE IF NOT EXISTS expense_claims (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  site_id INT NULL,
  client_id INT NULL,
  amount TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  receipt_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  requested_by INT NULL,
  decided_by INT NULL,
  paid_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  period VARCHAR(32) NOT NULL,
  run_type VARCHAR(32) NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'draft',
  preparer_id INT NULL,
  hr_by INT NULL,
  finance_by INT NULL,
  director_by INT NULL,
  locked_by INT NULL,
  paid_at DATETIME(3) NULL,
  wps_on_time TINYINT(1) NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (period, run_type)
);
CREATE TABLE IF NOT EXISTS payroll_run_lines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  run_id INT NOT NULL,
  worker_id INT NOT NULL,
  basic TEXT NOT NULL DEFAULT '0',
  allow_housing TEXT NOT NULL DEFAULT '0',
  allow_transport TEXT NOT NULL DEFAULT '0',
  allow_food TEXT NOT NULL DEFAULT '0',
  allow_other TEXT NOT NULL DEFAULT '0',
  overtime_pay TEXT NOT NULL DEFAULT '0',
  leave_pay TEXT NOT NULL DEFAULT '0',
  advance_recovery TEXT NOT NULL DEFAULT '0',
  other_deductions TEXT NOT NULL DEFAULT '0',
  unpaid_deduction TEXT NOT NULL DEFAULT '0',
  gratuity_provision TEXT NOT NULL DEFAULT '0',
  gross TEXT NOT NULL DEFAULT '0',
  net TEXT NOT NULL DEFAULT '0',
  wps_ok TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE (run_id, worker_id),
  FOREIGN KEY (run_id) REFERENCES payroll_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE payslips ADD COLUMN run_id INT NULL;
ALTER TABLE payslips ADD COLUMN advance_recovery TEXT NOT NULL DEFAULT '0';
ALTER TABLE payslips ADD COLUMN other_deductions TEXT NOT NULL DEFAULT '0';
CREATE TABLE IF NOT EXISTS invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  number VARCHAR(191) NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  subtotal TEXT NOT NULL DEFAULT '0',
  vat TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  paid_total TEXT NOT NULL DEFAULT '0',
  notes TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  issued_at DATETIME(3) NULL,
  finalized_by INT NULL,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id)
);
ALTER TABLE invoices ADD COLUMN period TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN invoice_format VARCHAR(32) NOT NULL DEFAULT 'standard';
ALTER TABLE invoices ADD COLUMN deduction TEXT NOT NULL DEFAULT '0';
CREATE TABLE IF NOT EXISTS invoice_lines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id INT NOT NULL,
  timesheet_line_id INT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  hours DOUBLE NOT NULL DEFAULT 0,
  bill_rate TEXT NOT NULL DEFAULT '0',
  amount TEXT NOT NULL DEFAULT '0',
  pay_cost TEXT NOT NULL DEFAULT '0',
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
);
ALTER TABLE invoice_lines ADD COLUMN job_order_id INT NULL;
ALTER TABLE invoice_lines ADD COLUMN source_key VARCHAR(191) NOT NULL DEFAULT '';
CREATE INDEX invoice_lines_source_key ON invoice_lines (source_key);
CREATE TABLE IF NOT EXISTS invoice_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id INT NOT NULL,
  amount TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'transfer',
  cheque_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  paid_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  recorded_by INT NULL,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS job_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  contract_id INT NULL,
  site_id INT NULL,
  trade TEXT NOT NULL DEFAULT '',
  headcount INT NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  request_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id)
);
ALTER TABLE job_orders ADD COLUMN client_request_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE job_orders ADD COLUMN day_count INT NOT NULL DEFAULT 1;
ALTER TABLE job_orders ADD COLUMN client_bill_amount TEXT NOT NULL DEFAULT '';
ALTER TABLE job_orders ADD COLUMN billing_status TEXT NOT NULL DEFAULT 'unbilled';
ALTER TABLE roster_shifts ADD COLUMN job_order_id INT NULL;
ALTER TABLE roster_shifts ADD CONSTRAINT roster_shifts_job_order_fk FOREIGN KEY (job_order_id) REFERENCES job_orders(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_id INT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before_data JSON NULL,
  after_data JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE INDEX audit_log_created ON audit_log (created_at);
CREATE TABLE IF NOT EXISTS announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT 'all',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX announcements_created ON announcements (created_at);
CREATE TABLE IF NOT EXISTS allowance_claims (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  kind VARCHAR(64) NOT NULL,
  period VARCHAR(32) NOT NULL,
  amount TEXT NOT NULL DEFAULT '0',
  note TEXT NOT NULL DEFAULT '',
  proof_stored TEXT NOT NULL DEFAULT '',
  proof_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3) NULL,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
CREATE INDEX allowance_claims_worker_period ON allowance_claims (worker_id, period, kind);
CREATE TABLE IF NOT EXISTS supplied_pay_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  period_mode VARCHAR(32) NOT NULL,
  period_key VARCHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'paid',
  note TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (period_mode, period_key)
);
CREATE TABLE IF NOT EXISTS supplied_pay_lines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  worker_id INT NOT NULL,
  amount TEXT NOT NULL DEFAULT '0',
  shift_ids JSON NOT NULL DEFAULT ('[]'),
  shift_count INT NOT NULL DEFAULT 0,
  hours DOUBLE NOT NULL DEFAULT 0,
  suggested_amount TEXT NOT NULL DEFAULT '0',
  payslip_id INT NULL,
  UNIQUE (batch_id, worker_id),
  FOREIGN KEY (batch_id) REFERENCES supplied_pay_batches(id) ON DELETE CASCADE,
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
);
ALTER TABLE expense_claims ADD COLUMN receipt_name TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  portal VARCHAR(64) NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE INDEX password_resets_email_portal ON password_resets (email, portal);
ALTER TABLE invoice_payments ADD COLUMN reference TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN pdc_cheque_no TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN pdc_bank TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN pdc_due_date TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN e_invoice_uuid TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN e_invoice_status TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN stage_at DATETIME(3) NULL;
ALTER TABLE workers ADD COLUMN offer_accepted_at DATETIME(3) NULL;
ALTER TABLE workers ADD COLUMN contract_accepted_at DATETIME(3) NULL;
CREATE TABLE IF NOT EXISTS client_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(191) NOT NULL UNIQUE,
  company TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  division TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  status VARCHAR(64) NOT NULL DEFAULT 'new',
  headcount INT NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  client_id INT NULL,
  job_order_id INT NULL,
  wp_id INT NULL,
  meta JSON NOT NULL DEFAULT ('{}'),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
  FOREIGN KEY (job_order_id) REFERENCES job_orders(id) ON DELETE SET NULL
);
CREATE INDEX client_requests_status ON client_requests (status);
CREATE INDEX client_requests_wp ON client_requests (wp_id);
ALTER TABLE client_requests ADD COLUMN dismissed_at DATETIME(3) NULL;

CREATE TABLE IF NOT EXISTS recruitment_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  request_reference VARCHAR(191) NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  number_of_openings INT NOT NULL DEFAULT 1,
  location TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT '',
  experience_required TEXT NOT NULL DEFAULT '',
  education_required TEXT NOT NULL DEFAULT '',
  required_skills TEXT NOT NULL DEFAULT '',
  responsibilities TEXT NOT NULL DEFAULT '',
  salary_min TEXT NOT NULL DEFAULT '',
  salary_max TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'AED',
  working_hours TEXT NOT NULL DEFAULT '',
  required_joining_date TEXT NOT NULL DEFAULT '',
  job_description TEXT NOT NULL DEFAULT '',
  additional_requirements TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal',
  status VARCHAR(64) NOT NULL DEFAULT 'draft',
  internal_notes TEXT NOT NULL DEFAULT '',
  change_request_notes TEXT NOT NULL DEFAULT '',
  assigned_to INT NULL,
  vacancy_id INT NULL,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_requests_client ON recruitment_requests (client_id);
CREATE INDEX recruitment_requests_status ON recruitment_requests (status);

CREATE TABLE IF NOT EXISTS recruitment_request_status_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  from_status TEXT NOT NULL DEFAULT '',
  to_status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  actor_user_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES recruitment_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

ALTER TABLE vacancies ADD COLUMN client_id INT NULL;
ALTER TABLE vacancies ADD COLUMN recruitment_request_id INT NULL;
ALTER TABLE vacancies ADD COLUMN vacancy_reference VARCHAR(191) NULL;
ALTER TABLE vacancies ADD COLUMN visibility TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE vacancies ADD COLUMN application_deadline TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN published_at DATETIME(3) NULL;
ALTER TABLE vacancies ADD COLUMN closed_at DATETIME(3) NULL;
ALTER TABLE vacancies ADD COLUMN assigned_to INT NULL;

CREATE TABLE IF NOT EXISTS recruitment_submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  candidate_id INT NOT NULL,
  vacancy_id INT NULL,
  recruitment_request_id INT NOT NULL,
  client_id INT NOT NULL,
  submission_reference VARCHAR(191) NOT NULL UNIQUE,
  anonymous_code VARCHAR(64) NOT NULL,
  anonymous_profile JSON NOT NULL DEFAULT ('{}'),
  screening JSON NOT NULL DEFAULT ('{}'),
  screening_status VARCHAR(64) NOT NULL DEFAULT 'new',
  redacted_cv_stored TEXT NOT NULL DEFAULT '',
  redacted_cv_name TEXT NOT NULL DEFAULT '',
  redaction_status VARCHAR(64) NOT NULL DEFAULT 'pending',
  redaction_notes TEXT NOT NULL DEFAULT '',
  approval_status VARCHAR(64) NOT NULL DEFAULT 'draft',
  approved_by INT NULL,
  approved_at DATETIME(3) NULL,
  shared_at DATETIME(3) NULL,
  client_status VARCHAR(64) NOT NULL DEFAULT 'awaiting_review',
  client_feedback TEXT NOT NULL DEFAULT '',
  client_reject_reason TEXT NOT NULL DEFAULT '',
  viewed_at DATETIME(3) NULL,
  identity_revealed TINYINT(1) NOT NULL DEFAULT 0,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  FOREIGN KEY (vacancy_id) REFERENCES vacancies(id) ON DELETE SET NULL,
  FOREIGN KEY (recruitment_request_id) REFERENCES recruitment_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_submissions_client ON recruitment_submissions (client_id);
CREATE INDEX recruitment_submissions_request ON recruitment_submissions (recruitment_request_id);
CREATE INDEX recruitment_submissions_candidate ON recruitment_submissions (candidate_id);
CREATE INDEX recruitment_submissions_approval ON recruitment_submissions (approval_status);

CREATE TABLE IF NOT EXISTS recruitment_profile_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  submission_id INT NOT NULL,
  version INT NOT NULL DEFAULT 1,
  anonymous_profile JSON NOT NULL DEFAULT ('{}'),
  redacted_cv_stored TEXT NOT NULL DEFAULT '',
  redacted_cv_name TEXT NOT NULL DEFAULT '',
  approved_by INT NULL,
  approved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (submission_id) REFERENCES recruitment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS recruitment_profile_access_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  submission_id INT NOT NULL,
  client_id INT NOT NULL,
  actor_user_id INT NULL,
  action VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (submission_id) REFERENCES recruitment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS recruitment_interviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  submission_id INT NOT NULL,
  interview_reference VARCHAR(191) NOT NULL UNIQUE,
  round_number INT NOT NULL DEFAULT 1,
  interview_type VARCHAR(32) NOT NULL DEFAULT 'online',
  scheduled_at DATETIME(3) NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
  location TEXT NOT NULL DEFAULT '',
  meeting_platform TEXT NOT NULL DEFAULT '',
  meeting_link TEXT NOT NULL DEFAULT '',
  interviewer_name TEXT NOT NULL DEFAULT '',
  interviewer_designation TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  preferred_date TEXT NOT NULL DEFAULT '',
  preferred_time TEXT NOT NULL DEFAULT '',
  candidate_confirmation VARCHAR(64) NOT NULL DEFAULT 'awaiting',
  client_confirmation VARCHAR(64) NOT NULL DEFAULT 'awaiting',
  attendance_status VARCHAR(64) NOT NULL DEFAULT 'awaiting_confirmation',
  feedback JSON NOT NULL DEFAULT ('{}'),
  result VARCHAR(64) NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  rescheduled_from_id INT NULL,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (submission_id) REFERENCES recruitment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_interviews_submission ON recruitment_interviews (submission_id);
CREATE INDEX recruitment_interviews_scheduled ON recruitment_interviews (scheduled_at);
ALTER TABLE recruitment_interviews ADD COLUMN candidate_notified_at DATETIME(3) NULL;

CREATE TABLE IF NOT EXISTS recruitment_placements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  submission_id INT NOT NULL,
  recruitment_request_id INT NOT NULL,
  client_id INT NOT NULL,
  candidate_id INT NOT NULL,
  selected_at DATETIME(3) NULL,
  offer_status VARCHAR(64) NOT NULL DEFAULT 'selected_by_client',
  offer_salary TEXT NOT NULL DEFAULT '',
  expected_joining_date TEXT NOT NULL DEFAULT '',
  actual_joining_date TEXT NOT NULL DEFAULT '',
  fee_trigger_reached_at DATETIME(3) NULL,
  status VARCHAR(64) NOT NULL DEFAULT 'selected_by_client',
  notes TEXT NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (submission_id) REFERENCES recruitment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (recruitment_request_id) REFERENCES recruitment_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
);
CREATE INDEX recruitment_placements_client ON recruitment_placements (client_id);
CREATE INDEX recruitment_placements_status ON recruitment_placements (status);

CREATE TABLE IF NOT EXISTS recruitment_agreements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  recruitment_request_id INT NULL,
  agreement_reference VARCHAR(191) NOT NULL UNIQUE,
  version INT NOT NULL DEFAULT 1,
  document_stored TEXT NOT NULL DEFAULT '',
  document_name TEXT NOT NULL DEFAULT '',
  fee_method VARCHAR(64) NOT NULL DEFAULT 'fixed',
  fee_value TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'AED',
  fee_trigger VARCHAR(64) NOT NULL DEFAULT 'joining',
  advance_enabled TINYINT(1) NOT NULL DEFAULT 0,
  advance_percentage TEXT NOT NULL DEFAULT '50',
  refund_policy TEXT NOT NULL DEFAULT 'refund_if_no_selection',
  protection_period_days INT NOT NULL DEFAULT 365,
  terms_text TEXT NOT NULL DEFAULT '',
  status VARCHAR(64) NOT NULL DEFAULT 'draft',
  accepted_by INT NULL,
  accepted_at DATETIME(3) NULL,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (recruitment_request_id) REFERENCES recruitment_requests(id) ON DELETE SET NULL,
  FOREIGN KEY (accepted_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_agreements_client ON recruitment_agreements (client_id);

CREATE TABLE IF NOT EXISTS recruitment_invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  recruitment_request_id INT NULL,
  placement_id INT NULL,
  agreement_id INT NULL,
  invoice_reference VARCHAR(191) NOT NULL UNIQUE,
  invoice_type VARCHAR(64) NOT NULL DEFAULT 'final',
  total_fee TEXT NOT NULL DEFAULT '0',
  advance_amount TEXT NOT NULL DEFAULT '0',
  balance_amount TEXT NOT NULL DEFAULT '0',
  amount_due TEXT NOT NULL DEFAULT '0',
  amount_paid TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'AED',
  issue_date TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  status VARCHAR(64) NOT NULL DEFAULT 'draft',
  notes TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (recruitment_request_id) REFERENCES recruitment_requests(id) ON DELETE SET NULL,
  FOREIGN KEY (placement_id) REFERENCES recruitment_placements(id) ON DELETE SET NULL,
  FOREIGN KEY (agreement_id) REFERENCES recruitment_agreements(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_invoices_client ON recruitment_invoices (client_id);
CREATE INDEX recruitment_invoices_status ON recruitment_invoices (status);

CREATE TABLE IF NOT EXISTS recruitment_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id INT NOT NULL,
  client_id INT NOT NULL,
  amount TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'AED',
  payment_method TEXT NOT NULL DEFAULT '',
  transaction_reference TEXT NOT NULL DEFAULT '',
  payment_date TEXT NOT NULL DEFAULT '',
  verification_status VARCHAR(64) NOT NULL DEFAULT 'pending',
  verified_by INT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (invoice_id) REFERENCES recruitment_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS recruitment_refunds (
  id INT AUTO_INCREMENT PRIMARY KEY,
  payment_id INT NULL,
  invoice_id INT NULL,
  client_id INT NOT NULL,
  recruitment_request_id INT NULL,
  amount TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'AED',
  reason TEXT NOT NULL DEFAULT '',
  eligibility_status VARCHAR(64) NOT NULL DEFAULT 'pending',
  approval_status VARCHAR(64) NOT NULL DEFAULT 'requested',
  approved_by INT NULL,
  approved_at DATETIME(3) NULL,
  refund_method TEXT NOT NULL DEFAULT '',
  refund_reference TEXT NOT NULL DEFAULT '',
  refunded_at DATETIME(3) NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (payment_id) REFERENCES recruitment_payments(id) ON DELETE SET NULL,
  FOREIGN KEY (invoice_id) REFERENCES recruitment_invoices(id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (recruitment_request_id) REFERENCES recruitment_requests(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_refunds_client ON recruitment_refunds (client_id);
CREATE INDEX recruitment_refunds_status ON recruitment_refunds (approval_status);

CREATE TABLE IF NOT EXISTS recruitment_activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_user_id INT NULL,
  client_id INT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NOT NULL DEFAULT '',
  action VARCHAR(128) NOT NULL,
  previous_value JSON NULL,
  new_value JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
);
CREATE INDEX recruitment_activity_entity ON recruitment_activity_log (entity_type, entity_id);
CREATE INDEX recruitment_activity_client ON recruitment_activity_log (client_id);
`;

const jsonColumns = new Set(
  [...schema.matchAll(/(?:^\s+|ADD COLUMN\s+)`?(\w+)`? JSON\b/gm)].map((match) => match[1]),
);

const LITERAL = /('(?:[^'\\]|\\.|'')*')/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]00:?00)$/;
const CAST = /::(?:double precision|timestamptz|timestamp|jsonb|json|integer|bigint|int|float|numeric|boolean|bool|text|date)\b(?:\[\])?/gi;
const IGNORED_ERRNO = new Set([1050, 1060, 1061, 1826]);

function mapCode(sql, fn) {
  return sql.split(LITERAL).map((part, i) => (i % 2 ? part : fn(part))).join('');
}

function rewriteExtractDay(sql) {
  const start = /EXTRACT\s*\(\s*DAY\s+FROM\s*\(\s*now\(\)\s*-\s*/i;
  let out = sql;
  for (let match = start.exec(out); match; match = start.exec(out)) {
    const from = match.index + match[0].length;
    let depth = 1;
    let i = from;
    for (; i < out.length && depth; i += 1) {
      if (out[i] === '(') depth += 1;
      else if (out[i] === ')') depth -= 1;
    }
    const close = /^\s*\)/.exec(out.slice(i));
    if (depth || !close) break;
    const operand = out.slice(from, i - 1).trim();
    out = `${out.slice(0, match.index)}TIMESTAMPDIFF(DAY, ${operand}, NOW(3))${out.slice(i + close[0].length)}`;
  }
  return out;
}

export function adaptSql(sql) {
  let out = rewriteExtractDay(String(sql))
    .replace(
      /\(\s*([\w.]+)\s*->>\s*'([^'$][^']*)'\s*\)\s*::\s*boolean/gi,
      (_, col, key) => `(JSON_UNQUOTE(JSON_EXTRACT(${col}, '$.${key}')) IN ('true', '1'))`,
    )
    .replace(
      /([\w.]+)\s*->>\s*'([^'$][^']*)'/g,
      (_, col, key) => `JSON_UNQUOTE(JSON_EXTRACT(${col}, '$.${key}'))`,
    )
    .replace(
      /([\w.]+)\s*->(?!>)\s*'([^'$][^']*)'/g,
      (_, col, key) => `JSON_EXTRACT(${col}, '$.${key}')`,
    );
  out = mapCode(out, (code) => code
    .replace(/\bILIKE\b/gi, 'LIKE')
    .replace(/\b([A-Za-z_][\w.]*)::date\b/gi, 'DATE($1)')
    .replace(CAST, '')
    .replace(/\bAS\s+numeric\b/gi, 'AS DECIMAL(20,4)')
    .replace(/\bAS\s+(?:integer|int)\b/gi, 'AS SIGNED')
    .replace(/\bAS\s+text\b/gi, 'AS CHAR')
    .replace(/\bnow\(\)/gi, 'NOW(3)')
    .replace(/(?<![\w`$])lines(?![\w`(])/g, '`lines`'));
  return out.replace(
    /INTERVAL\s+'\s*(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*'/gi,
    (_, amount, unit) => `INTERVAL ${amount} ${unit.toUpperCase()}`,
  );
}

function toParam(value) {
  if (value === undefined) return null;
  if (value === null || value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') {
    return ISO_UTC.test(value)
      ? value.replace('T', ' ').replace(/(?:Z|[+-]00:?00)$/, '').slice(0, 23)
      : value;
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

function toPositional(sql, params = []) {
  const values = [];
  const text = mapCode(sql, (code) => code.replace(/\$(\d+)/g, (_, n) => {
    values.push(toParam(params[Number(n) - 1]));
    return '?';
  }));
  return { text, values };
}

function parseJsonColumns(row) {
  for (const key of jsonColumns) {
    const value = row[key];
    if (typeof value === 'string' && (/^[[{"]/.test(value) || value === 'null')) {
      try {
        row[key] = JSON.parse(value);
      } catch {
        // keep original text
      }
    }
  }
  return row;
}

function shape([data]) {
  if (Array.isArray(data)) {
    const rows = data.map((row) => (row && typeof row === 'object' ? parseJsonColumns(row) : row));
    return { rows, rowCount: rows.length, insertId: 0 };
  }
  return { rows: [], rowCount: data.affectedRows ?? 0, insertId: data.insertId ?? 0 };
}

function splitReturning(sql) {
  const match = String(sql).match(/\bRETURNING\b([\s\S]*)$/i);
  if (!match) return null;
  const head = String(sql).slice(0, match.index).trim();
  const cols = match[1].trim().replace(/;+\s*$/, '') || '*';
  return { head, cols };
}

async function runWithoutReturning(executor, adaptedSql, params) {
  const parts = splitReturning(adaptedSql);
  if (!parts) {
    const { text, values } = toPositional(adaptedSql, params);
    return shape(await executor.query(text, values));
  }
  const { head, cols } = parts;
  const { text, values } = toPositional(head, params);
  const write = shape(await executor.query(text, values));

  const insertMatch = head.match(/^\s*INSERT\s+INTO\s+`?(\w+)`?/i);
  if (insertMatch && write.insertId) {
    const table = insertMatch[1];
    const selectCols = cols === '*' ? '*' : cols;
    const selected = shape(await executor.query(
      `SELECT ${selectCols} FROM \`${table}\` WHERE id = ?`,
      [write.insertId],
    ));
    return { ...selected, insertId: write.insertId, rowCount: selected.rows.length || write.rowCount };
  }

  const updateMatch = head.match(/^\s*UPDATE\s+`?(\w+)`?([\s\S]*?)\bWHERE\b([\s\S]*)$/i);
  if (updateMatch) {
    const table = updateMatch[1];
    const whereSql = updateMatch[3].trim();
    // Reuse the same bound values: $n in WHERE already expanded into `values` in order of appearance in head.
    // Rebuild WHERE with the trailing param slice by re-running toPositional on WHERE alone is unsafe;
    // instead SELECT using the full adapted WHERE expression with the original params.
    const whereAdapted = adaptSql(`SELECT ${cols === '*' ? '*' : cols} FROM \`${table}\` WHERE ${whereSql}`);
    const whereQuery = toPositional(whereAdapted, params);
    const selected = shape(await executor.query(whereQuery.text, whereQuery.values));
    return { ...selected, insertId: write.insertId, rowCount: selected.rows.length || write.rowCount };
  }

  return write;
}

async function run(executor, sql, params) {
  const adapted = adaptSql(sql);
  const { text, values } = toPositional(adapted, params);
  try {
    return shape(await executor.query(text, values));
  } catch (err) {
    if (err?.errno === 1062) err.code = '23505';
    // MySQL 8 has no RETURNING; some MariaDB builds reject UPDATE … RETURNING.
    if ((err?.errno === 1064 || /RETURNING/i.test(err?.message || '')) && /\bRETURNING\b/i.test(adapted)) {
      return runWithoutReturning(executor, adapted, params);
    }
    throw err;
  }
}

export const pool = {
  query: (sql, params) => run(rawPool, sql, params),
  async connect() {
    const connection = await rawPool.getConnection();
    return {
      query: (sql, params) => run(connection, sql, params),
      release: (err) => (err ? connection.destroy() : connection.release()),
    };
  },
  end: () => rawPool.end(),
};

const statements = schema
  .split(/;[ \t]*\r?\n/)
  .map((statement) => statement.trim().replace(/;$/, ''))
  .filter(Boolean)
  .map((statement) => {
    const prepared = statement.replace(/(\bTEXT NOT NULL DEFAULT )('[^']*')/g, '$1($2)');
    return /^CREATE TABLE/i.test(prepared)
      ? `${prepared} ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      : prepared;
  });

export async function migrate() {
  for (const statement of statements) {
    try {
      await rawPool.query(statement);
    } catch (err) {
      if (IGNORED_ERRNO.has(err?.errno) || /errno: 121\b/.test(err?.message || '')) continue;
      err.message = `${err.message} [migrate: ${statement.split('\n')[0].slice(0, 120)}]`;
      throw err;
    }
  }
}

export async function query(text, params) {
  return pool.query(text, params);
}
