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
`;

export async function migrate() {
  await pool.query(schema);
}

export async function query(text, params) {
  return pool.query(text, params);
}
