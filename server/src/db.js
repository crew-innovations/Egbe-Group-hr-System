import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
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
`;

export async function migrate() {
  await pool.query(schema);
}

export async function query(text, params) {
  return pool.query(text, params);
}
