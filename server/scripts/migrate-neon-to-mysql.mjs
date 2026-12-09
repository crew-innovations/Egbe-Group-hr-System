/**
 * One-time: export all tables from Neon Postgres and import into Hostinger MySQL.
 *
 * Usage (from hr/server):
 *   NEON_DATABASE_URL=postgresql://... DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... node scripts/migrate-neon-to-mysql.mjs
 *
 * Requires: npm i pg mysql2 (pg only needed for this script).
 */
import pg from 'pg';
import mysql from 'mysql2/promise';
import { migrate } from '../src/db.js';

const neonUrl = process.env.NEON_DATABASE_URL || process.env.DATABASE_URL_PG || '';
if (!neonUrl.startsWith('postgres')) {
  console.error('Set NEON_DATABASE_URL to the Neon postgres connection string.');
  process.exit(1);
}

const pgPool = new pg.Pool({
  connectionString: neonUrl,
  ssl: { rejectUnauthorized: false },
});

const mysqlPool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: 'utf8mb4',
  dateStrings: true,
  multipleStatements: false,
});

const TABLES = [
  'workers', 'users', 'sessions', 'placements', 'documents', 'onboarding_steps',
  'vacancies', 'candidates', 'profile_requests', 'letter_requests', 'clients',
  'client_documents', 'sites', 'contracts', 'rate_cards', 'roster_shifts',
  'ledger_entries', 'letter_doc_counters', 'punches', 'timesheet_lines',
  'notifications', 'leave_requests', 'payslips', 'hr_settings', 'advances',
  'deductions', 'expense_claims', 'payroll_runs', 'payroll_run_lines',
  'invoices', 'invoice_lines', 'invoice_payments', 'job_orders', 'audit_log',
  'announcements', 'allowance_claims', 'supplied_pay_batches', 'supplied_pay_lines',
  'password_resets', 'client_requests',
];

function serialize(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 23).replace('T', ' ');
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

async function main() {
  console.log('Ensuring MySQL schema…');
  await migrate();

  for (const table of TABLES) {
    let rows;
    try {
      const result = await pgPool.query(`SELECT * FROM ${table}`);
      rows = result.rows;
    } catch (err) {
      console.warn(`skip ${table}: ${err.message}`);
      continue;
    }
    if (!rows.length) {
      console.log(`${table}: 0 rows`);
      continue;
    }
    const cols = Object.keys(rows[0]);
    const placeholders = `(${cols.map(() => '?').join(',')})`;
    const sql = `REPLACE INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES ${placeholders}`;
    let n = 0;
    for (const row of rows) {
      await mysqlPool.query(sql, cols.map((c) => serialize(row[c])));
      n += 1;
    }
    console.log(`${table}: ${n} rows`);
  }

  await pgPool.end();
  await mysqlPool.end();
  console.log('Done.');
}

main().catch(async (err) => {
  console.error(err);
  try { await pgPool.end(); } catch { /* ignore */ }
  try { await mysqlPool.end(); } catch { /* ignore */ }
  process.exit(1);
});
