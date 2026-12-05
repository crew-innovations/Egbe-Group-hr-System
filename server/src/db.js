import pg from 'pg';

const { Pool } = pg;

/** Drop URL sslmode so Pool ssl wins and pg does not warn about require→verify-full. */
function connectionStringWithoutSslMode(url) {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('ssl');
    return parsed.toString();
  } catch {
    return String(url)
      .replace(/([?&])sslmode=[^&]*/gi, '$1')
      .replace(/[?&]$/, '')
      .replace(/\?&/, '?');
  }
}

export const pool = new Pool({
  connectionString: connectionStringWithoutSslMode(process.env.DATABASE_URL),
  // Neon needs TLS; local Node often lacks the CA bundle, so we do not verify peer certs.
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : undefined,
});

const schema = `
CREATE TABLE IF NOT EXISTS workers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  identity JSONB NOT NULL,
  immigration JSONB NOT NULL,
  contract JSONB NOT NULL,
  pay JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  role_label TEXT NOT NULL,
  caps JSONB NOT NULL,
  sites JSONB NOT NULL DEFAULT '[]',
  worker_id INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower ON users (lower(email));
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portal TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS placements (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  client TEXT NOT NULL,
  site TEXT NOT NULL,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT '',
  number TEXT NOT NULL DEFAULT '',
  expiry TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  versions JSONB NOT NULL DEFAULT '[]'
);
ALTER TABLE workers ADD COLUMN IF NOT EXISTS candidate_id INTEGER;
ALTER TABLE workers ADD COLUMN IF NOT EXISTS hire_type TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS onboarding_steps (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT false,
  note TEXT NOT NULL DEFAULT '',
  done_at TIMESTAMPTZ,
  done_by INTEGER,
  UNIQUE (worker_id, step_key)
);
CREATE TABLE IF NOT EXISTS vacancies (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  trade TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS salary TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS openings TEXT NOT NULL DEFAULT '';
ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS wp_id INTEGER;
CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  vacancy_id INTEGER,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  nationality TEXT NOT NULL DEFAULT '',
  trade TEXT NOT NULL DEFAULT '',
  visa_note TEXT NOT NULL DEFAULT '',
  cv_stored TEXT NOT NULL DEFAULT '',
  cv_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  worker_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS wp_id INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS candidates_wp_id_unique ON candidates (wp_id) WHERE wp_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS profile_requests (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  fields JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS letter_requests (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS file_stored TEXT NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS file_name TEXT NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS document_id TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY,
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
  po_required BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active',
  internal BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS owner_name TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS owner_id_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_person TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS registered_address TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS billing_address TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS compliance_status TEXT NOT NULL DEFAULT 'docs_pending';
CREATE TABLE IF NOT EXISTS client_documents (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'other',
  number TEXT NOT NULL DEFAULT '',
  expiry TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_documents_client ON client_documents (client_id);
CREATE TABLE IF NOT EXISTS sites (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  radius_m INTEGER NOT NULL DEFAULT 150,
  indoor_outdoor TEXT NOT NULL DEFAULT 'outdoor',
  induction_note TEXT NOT NULL DEFAULT '',
  supervisor_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS contracts (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'hourly',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  timesheet_approval BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS reference TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS headcount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS primary_site_id INTEGER;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS work_location_note TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS monthly_value TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'AED';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS payment_terms_override TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS client_signatory TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS egbe_signatory TEXT NOT NULL DEFAULT '';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS renewal_notice_days INTEGER NOT NULL DEFAULT 90;
CREATE TABLE IF NOT EXISTS rate_cards (
  id SERIAL PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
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
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE rate_cards ADD COLUMN IF NOT EXISTS created_by INTEGER;
ALTER TABLE placements ADD COLUMN IF NOT EXISTS client_id INTEGER;
ALTER TABLE placements ADD COLUMN IF NOT EXISTS site_id INTEGER;
CREATE TABLE IF NOT EXISTS roster_shifts (
  id SERIAL PRIMARY KEY,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '08:00',
  end_time TEXT NOT NULL DEFAULT '17:00',
  worker_id INTEGER REFERENCES workers(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS pay_amount TEXT;
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS paid_amount TEXT NOT NULL DEFAULT '0';
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS pay_note TEXT NOT NULL DEFAULT '';
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS assignment_status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS reject_reason TEXT NOT NULL DEFAULT '';
UPDATE roster_shifts
SET assignment_status = 'accepted'
WHERE worker_id IS NOT NULL AND assignment_status = 'open';
CREATE TABLE IF NOT EXISTS ledger_entries (
  id SERIAL PRIMARY KEY,
  party_type TEXT NOT NULL,
  party_id INTEGER NOT NULL,
  entry_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount TEXT NOT NULL,
  balance_after TEXT NOT NULL DEFAULT '0',
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_entries_party ON ledger_entries (party_type, party_id, entry_date, id);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_ref_unique
  ON ledger_entries (party_type, party_id, kind, ref_type, ref_id)
  WHERE ref_type <> '' AND ref_id <> '';
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS settled_amount TEXT NOT NULL DEFAULT '0';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS fields JSONB NOT NULL DEFAULT '{}';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS document_number TEXT NOT NULL DEFAULT '';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS template_version TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE letter_requests ADD COLUMN IF NOT EXISTS issued_snapshot JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS letter_requests_document_number_uq
  ON letter_requests (document_number) WHERE document_number <> '';
CREATE TABLE IF NOT EXISTS letter_doc_counters (
  prefix TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, year)
);
ALTER TABLE sites ADD COLUMN IF NOT EXISTS outside_fence TEXT NOT NULL DEFAULT 'flag';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS face_photo TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS face_descriptor JSONB;
ALTER TABLE workers ADD COLUMN IF NOT EXISTS clock_pin_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS punches (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  site_id INTEGER NOT NULL REFERENCES sites(id),
  roster_shift_id INTEGER REFERENCES roster_shifts(id) ON DELETE SET NULL,
  punched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'phone',
  face_result TEXT NOT NULL DEFAULT 'skipped',
  face_score DOUBLE PRECISION,
  photo_path TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  accuracy_m DOUBLE PRECISION,
  inside_geofence BOOLEAN,
  exception BOOLEAN NOT NULL DEFAULT false,
  exception_reason TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  work_date TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE punches ADD COLUMN IF NOT EXISTS review_flag TEXT NOT NULL DEFAULT '';
ALTER TABLE punches ADD COLUMN IF NOT EXISTS device_fingerprint TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS timesheet_lines (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  site_id INTEGER NOT NULL REFERENCES sites(id),
  client_id INTEGER,
  contract_id INTEGER,
  work_date TEXT NOT NULL,
  time_in TIMESTAMPTZ,
  time_out TIMESTAMPTZ,
  normal_hours DOUBLE PRECISION NOT NULL DEFAULT 0,
  ot_hours DOUBLE PRECISION NOT NULL DEFAULT 0,
  pay_rate TEXT NOT NULL DEFAULT '',
  bill_rate TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  punch_in_id INTEGER,
  punch_out_id INTEGER,
  warnings JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (worker_id, site_id, work_date)
);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_unread ON notifications (user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS leave_requests (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days DOUBLE PRECISION NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS payslips (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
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
  lines JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'issued',
  issued_by INTEGER,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (worker_id, period)
);
CREATE TABLE IF NOT EXISTS hr_settings (
  id INTEGER PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE timesheet_lines ADD COLUMN IF NOT EXISTS hour_type TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE timesheet_lines ADD COLUMN IF NOT EXISTS client_approved BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE timesheet_lines ADD COLUMN IF NOT EXISTS adjustment_of INTEGER;
ALTER TABLE timesheet_lines ADD COLUMN IF NOT EXISTS adjustment_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS registered_device TEXT NOT NULL DEFAULT '';
ALTER TABLE workers ADD COLUMN IF NOT EXISTS deduction_consent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS client_id INTEGER;
CREATE TABLE IF NOT EXISTS advances (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  amount TEXT NOT NULL,
  earned_basis TEXT NOT NULL DEFAULT '0',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  requested_by INTEGER,
  supervisor_by INTEGER,
  hr_by INTEGER,
  finance_by INTEGER,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
ALTER TABLE advances ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'advance';
CREATE TABLE IF NOT EXISTS deductions (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  carry_forward BOOLEAN NOT NULL DEFAULT false,
  consent_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE deductions ADD COLUMN IF NOT EXISTS confirmed_by INTEGER;
ALTER TABLE deductions ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS expense_claims (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  site_id INTEGER,
  client_id INTEGER,
  amount TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  receipt_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  requested_by INTEGER,
  decided_by INTEGER,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id SERIAL PRIMARY KEY,
  period TEXT NOT NULL,
  run_type TEXT NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'draft',
  preparer_id INTEGER,
  hr_by INTEGER,
  finance_by INTEGER,
  director_by INTEGER,
  locked_by INTEGER,
  paid_at TIMESTAMPTZ,
  wps_on_time BOOLEAN,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period, run_type)
);
CREATE TABLE IF NOT EXISTS payroll_run_lines (
  id SERIAL PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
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
  wps_ok BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (run_id, worker_id)
);
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS run_id INTEGER;
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS advance_recovery TEXT NOT NULL DEFAULT '0';
ALTER TABLE payslips ADD COLUMN IF NOT EXISTS other_deductions TEXT NOT NULL DEFAULT '0';
CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  subtotal TEXT NOT NULL DEFAULT '0',
  vat TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  paid_total TEXT NOT NULL DEFAULT '0',
  notes TEXT NOT NULL DEFAULT '',
  issued_at TIMESTAMPTZ,
  finalized_by INTEGER,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoice_lines (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  timesheet_line_id INTEGER UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  hours DOUBLE PRECISION NOT NULL DEFAULT 0,
  bill_rate TEXT NOT NULL DEFAULT '0',
  amount TEXT NOT NULL DEFAULT '0',
  pay_cost TEXT NOT NULL DEFAULT '0'
);
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS job_order_id INTEGER;
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS source_key TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_source_key_uq
  ON invoice_lines (source_key) WHERE source_key <> '';
CREATE TABLE IF NOT EXISTS invoice_payments (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'transfer',
  cheque_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by INTEGER
);
CREATE TABLE IF NOT EXISTS job_orders (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  contract_id INTEGER,
  site_id INTEGER,
  trade TEXT NOT NULL DEFAULT '',
  headcount INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  request_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE job_orders ADD COLUMN IF NOT EXISTS client_request_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE job_orders ADD COLUMN IF NOT EXISTS day_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE job_orders ADD COLUMN IF NOT EXISTS client_bill_amount TEXT NOT NULL DEFAULT '';
ALTER TABLE job_orders ADD COLUMN IF NOT EXISTS billing_status TEXT NOT NULL DEFAULT 'unbilled';
ALTER TABLE roster_shifts ADD COLUMN IF NOT EXISTS job_order_id INTEGER REFERENCES job_orders(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log (created_at DESC);
CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT 'all',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS announcements_created ON announcements (created_at DESC);
CREATE TABLE IF NOT EXISTS allowance_claims (
  id SERIAL PRIMARY KEY,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  period TEXT NOT NULL,
  amount TEXT NOT NULL DEFAULT '0',
  note TEXT NOT NULL DEFAULT '',
  proof_stored TEXT NOT NULL DEFAULT '',
  proof_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS allowance_claims_worker_period ON allowance_claims (worker_id, period, kind);
CREATE TABLE IF NOT EXISTS supplied_pay_batches (
  id SERIAL PRIMARY KEY,
  period_mode TEXT NOT NULL,
  period_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paid',
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period_mode, period_key)
);
CREATE TABLE IF NOT EXISTS supplied_pay_lines (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES supplied_pay_batches(id) ON DELETE CASCADE,
  worker_id INTEGER NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  amount TEXT NOT NULL DEFAULT '0',
  shift_ids JSONB NOT NULL DEFAULT '[]',
  shift_count INTEGER NOT NULL DEFAULT 0,
  hours DOUBLE PRECISION NOT NULL DEFAULT 0,
  suggested_amount TEXT NOT NULL DEFAULT '0',
  payslip_id INTEGER,
  UNIQUE (batch_id, worker_id)
);
ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS receipt_name TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  portal TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_email_portal ON password_resets (email, portal);
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS reference TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS pdc_cheque_no TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS pdc_bank TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS pdc_due_date TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS e_invoice_uuid TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS e_invoice_status TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS stage_at TIMESTAMPTZ;
ALTER TABLE workers ADD COLUMN IF NOT EXISTS offer_accepted_at TIMESTAMPTZ;
ALTER TABLE workers ADD COLUMN IF NOT EXISTS contract_accepted_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS client_requests (
  id SERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  division TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  headcount INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  job_order_id INTEGER REFERENCES job_orders(id) ON DELETE SET NULL,
  wp_id INTEGER,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_requests_status ON client_requests (status);
CREATE INDEX IF NOT EXISTS client_requests_wp ON client_requests (wp_id);
`;

export async function migrate() {
  await pool.query(schema);
}

export async function query(text, params) {
  return pool.query(text, params);
}
