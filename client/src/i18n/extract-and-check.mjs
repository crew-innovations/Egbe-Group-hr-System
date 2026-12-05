import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const screens = path.join(root, 'screens');
const files = fs.readdirSync(screens).filter((f) => f.endsWith('.jsx'));
const hits = new Set();
for (const file of files) {
  const text = fs.readFileSync(path.join(screens, file), 'utf8');
  for (const m of text.matchAll(/>([A-Za-z][^<>{}\n]{1,80})</g)) {
    const s = m[1].trim();
    if (s && !s.includes('className')) hits.add(s);
  }
  for (const m of text.matchAll(/(?:title|lede|eyebrow|label|placeholder)=["']([^"']{2,100})["']/g)) {
    hits.add(m[1].trim());
  }
}
console.log([...hits].sort().join('\n'));
console.log('--- count', hits.size);
