import fs from 'fs';
import path from 'path';

const dir = path.resolve('scripts/neon-export');
const man = JSON.parse(fs.readFileSync(path.join(dir, '_manifest.json'), 'utf8'));

function quote(s) {
  return `'${String(s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')}'`;
}

function esc(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') return quote(JSON.stringify(v));
  return quote(v);
}

const out = ['SET NAMES utf8mb4;', 'SET FOREIGN_KEY_CHECKS=0;'];
for (const [table, count] of Object.entries(man)) {
  if (count <= 0) continue;
  const rows = JSON.parse(fs.readFileSync(path.join(dir, `${table}.json`), 'utf8'));
  if (!rows.length) continue;
  const cols = Object.keys(rows[0]);
  for (const row of rows) {
    out.push(
      `REPLACE INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES (${cols.map((c) => esc(row[c])).join(',')});`,
    );
  }
}
out.push('SET FOREIGN_KEY_CHECKS=1;');
const dest = path.join(dir, 'data.sql');
fs.writeFileSync(dest, out.join('\n'));
console.log('wrote', dest, fs.statSync(dest).size);
