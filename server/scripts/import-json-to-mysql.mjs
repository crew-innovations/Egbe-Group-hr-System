import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { migrate } from '../src/db.js';

const dir = path.resolve('scripts/neon-export');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, '_manifest.json'), 'utf8'));

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: 'utf8mb4',
  dateStrings: true,
  multipleStatements: false,
});

function serialize(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

console.log('Connecting', process.env.DB_HOST, process.env.DB_NAME);
await migrate();

for (const [table, count] of Object.entries(manifest)) {
  if (count < 0) continue;
  const file = path.join(dir, `${table}.json`);
  if (!fs.existsSync(file)) continue;
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!rows.length) {
    console.log(`${table}: 0`);
    continue;
  }
  const cols = Object.keys(rows[0]);
  const ph = `(${cols.map(() => '?').join(',')})`;
  const sql = `REPLACE INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES ${ph}`;
  let n = 0;
  for (const row of rows) {
    await pool.query(sql, cols.map((c) => serialize(row[c])));
    n += 1;
  }
  console.log(`${table}: ${n}`);
}

await pool.end();
console.log('Import done');
