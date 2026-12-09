import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import pg from 'pg';

const neonUrl = process.env.NEON_DATABASE_URL || '';
if (!neonUrl.startsWith('postgres')) {
  console.error('NEON_DATABASE_URL missing');
  process.exit(1);
}

const outDir = path.resolve('scripts/neon-export');
fs.mkdirSync(outDir, { recursive: true });

const pool = new pg.Pool({
  connectionString: neonUrl,
  ssl: { rejectUnauthorized: false },
});

const tables = [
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

const manifest = {};
for (const table of tables) {
  try {
    const result = await pool.query(`SELECT * FROM ${table}`);
    const file = path.join(outDir, `${table}.json`);
    fs.writeFileSync(file, JSON.stringify(result.rows));
    manifest[table] = result.rows.length;
    console.log(`${table}: ${result.rows.length}`);
  } catch (err) {
    console.warn(`skip ${table}: ${err.message}`);
    manifest[table] = -1;
  }
}
fs.writeFileSync(path.join(outDir, '_manifest.json'), JSON.stringify(manifest, null, 2));
await pool.end();
console.log('Exported to', outDir);
