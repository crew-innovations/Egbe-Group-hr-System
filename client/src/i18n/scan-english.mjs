import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsx'));
const report = [];

for (const file of files) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  const hasT = text.includes('useT');
  const found = new Set();
  for (const m of text.matchAll(/label:\s*['"]([^'"]+)['"]/g)) found.add(m[1]);
  for (const m of text.matchAll(/>([A-Z][A-Za-z0-9][^<>{}\n]{1,70})</g)) found.add(m[1].trim());
  for (const m of text.matchAll(/(?:title|lede|eyebrow|placeholder|aria-label)=['"]([^'"]+)['"]/g)) found.add(m[1]);
  for (const m of text.matchAll(/\{['"]([A-Z][A-Za-z ]{2,40})['"]\}/g)) found.add(m[1]);
  const list = [...found].filter((s) => /[A-Za-z]{3}/.test(s) && !s.includes('http') && !s.includes('${'));
  if (!hasT || list.length) {
    report.push({
      file,
      hasT,
      count: list.length,
      samples: list.slice(0, 40),
    });
  }
}

report.sort((a, b) => b.count - a.count);
for (const row of report) {
  console.log(`\n## ${row.file} (useT=${row.hasT}, n=${row.count})`);
  console.log(row.samples.join('\n'));
}
console.log(`\nTOTAL FILES WITH ENGLISH: ${report.length}`);
