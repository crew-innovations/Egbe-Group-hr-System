import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');
let n = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsx'))) {
  const full = path.join(dir, file);
  let src = fs.readFileSync(full, 'utf8');
  if (!src.includes('statusLabel(')) continue;
  const importLine = src.split('\n').find((line) => line.includes("from '../i18n'") || line.includes('from "../i18n"'));
  if (importLine && importLine.includes('statusLabel')) continue;

  if (/import \{[^}]+\} from '\.\.\/i18n'/.test(src)) {
    src = src.replace(/import \{([^}]+)\} from '\.\.\/i18n';/, (match, inner) => {
      if (inner.includes('statusLabel')) return match;
      return `import { ${inner.trim().replace(/,\s*$/, '')}, statusLabel } from '../i18n';`;
    });
  } else if (/import \{[^}]+\} from "\.\.\/i18n"/.test(src)) {
    src = src.replace(/import \{([^}]+)\} from "\.\.\/i18n";/, (match, inner) => {
      if (inner.includes('statusLabel')) return match;
      return `import { ${inner.trim().replace(/,\s*$/, '')}, statusLabel } from "../i18n";`;
    });
  } else {
    src = `import { statusLabel, useT } from '../i18n';\n${src}`;
  }
  fs.writeFileSync(full, src);
  n += 1;
  console.log('fixed', file);
}
console.log('done', n);
