/** Replace raw status pill renders with statusLabel(t, …). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const screensDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');
const patterns = [
  [/>\{(\w+)\.status\}</g, '>{statusLabel(t, $1.status)}<'],
  [/\{(\w+)\.status\}/g, (all, obj, offset, src) => {
    // skip if already statusLabel
    const before = src.slice(Math.max(0, offset - 20), offset);
    if (before.includes('statusLabel')) return all;
    // skip inside strings / comparisons roughly
    if (before.includes("=== ") || before.includes("!== ") || before.includes("'") || before.includes('"')) return all;
    return `{statusLabel(t, ${obj}.status)}`;
  }],
];

let changed = 0;
for (const file of fs.readdirSync(screensDir).filter((f) => f.endsWith('.jsx'))) {
  const full = path.join(screensDir, file);
  let src = fs.readFileSync(full, 'utf8');
  if (!src.includes('.status')) continue;
  const before = src;
  // only replace JSX pill-like usages: >{row.status}< or {row.status} inside span/pill
  src = src.replace(/>(\{)(\w+)\.status(\})</g, '>{statusLabel(t, $2.status)}<');
  src = src.replace(/className=\{[^}]*pill[^}]*\}[^>]*>\{(\w+)\.status\}/g, (all) => all.replace(/\{(\w+)\.status\}/, '{statusLabel(t, $1.status)}'));
  src = src.replace(/<span className="pill[^"]*">\{(\w+)\.status\}<\/span>/g, '<span className="pill">{statusLabel(t, $1.status)}</span>');
  src = src.replace(/<span className=\{[^}]+\}>\{(\w+)\.status\}<\/span>/g, (all, obj) => all.replace(`{${obj}.status}`, `{statusLabel(t, ${obj}.status)}`));

  if (src !== before) {
    if (!src.includes('statusLabel')) {
      if (src.includes("from '../i18n'")) {
        src = src.replace(/import \{([^}]+)\} from '\.\.\/i18n';/, (m, inner) => {
          if (inner.includes('statusLabel')) return m;
          return `import { ${inner.trim().replace(/,?$/, '')}, statusLabel } from '../i18n';`;
        });
      } else {
        src = `import { statusLabel, useT } from '../i18n';\n${src}`;
      }
    }
    // fix duplicate imports
    src = src.replace(/import \{ ([^}]*), statusLabel, statusLabel \}/g, 'import { $1, statusLabel }');
    fs.writeFileSync(full, src);
    changed += 1;
    console.log('status pills', file);
  }
}
console.log('changed', changed);
