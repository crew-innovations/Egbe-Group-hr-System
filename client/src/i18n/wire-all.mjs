/**
 * Ensure useT on every screen.
 * Wrap chip/tab labels at RENDER time: {item.label} -> {t(item.label)}
 * Wrap known phrase attrs and short JSX text with t('…').
 * Do NOT rewrite module-level label: '…' (t would be out of scope).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const screensDir = path.resolve(here, '../screens');
const ar = JSON.parse(fs.readFileSync(path.join(here, 'ar.json'), 'utf8'));

const phraseKeys = new Set(
  Object.keys(ar).filter((k) => !k.includes('.') && /[A-Za-z]/.test(k) && k.length >= 2 && k.length <= 80),
);

function ensureImportAndHook(src) {
  let out = src;
  if (!out.includes("from '../i18n'") && !out.includes('from "../i18n"')) {
    if (out.includes("from '../auth'")) {
      out = out.replace("from '../auth';\n", "from '../auth';\nimport { useT } from '../i18n';\n");
    } else if (/import .+ from ['"]react['"];/.test(out)) {
      out = out.replace(/(import .+ from ['"]react['"];\n)/, "$1import { useT } from '../i18n';\n");
    } else {
      out = `import { useT } from '../i18n';\n${out}`;
    }
  }
  if (!/const \{[^}]*\bt\b[^}]*\} = useT\(\)/.test(out)) {
    if (/const \{[^}]*\} = useAuth\(\);/.test(out)) {
      out = out.replace(/(const \{[^}]*\} = useAuth\(\);)/, "$1\n  const { t } = useT();");
    } else if (/export function \w+\([^)]*\) \{/.test(out)) {
      out = out.replace(/(export function \w+\([^)]*\) \{\n)/, '$1  const { t } = useT();\n');
    }
  }
  return out;
}

/** Only transform inside the main export function body (best-effort brace scan). */
function mapInsideExportFunction(src, fn) {
  const match = src.match(/export function \w+\([^)]*\) \{/);
  if (!match) return fn(src);
  const start = match.index + match[0].length - 1; // at '{'
  let depth = 0;
  let end = start;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const before = src.slice(0, start + 1);
  const body = src.slice(start + 1, end);
  const after = src.slice(end);
  return before + fn(body) + after;
}

function wrapInBody(body) {
  let out = body;

  out = out.replace(/\b(title|eyebrow|lede|placeholder|aria-label)="([^"]+)"/g, (all, attr, val) => {
    if (!phraseKeys.has(val)) return all;
    return `${attr}={t('${val.replace(/'/g, "\\'")}')}`;
  });

  // label: 'Foo' only inside component body (safe — t exists)
  out = out.replace(/\blabel:\s*'([^']+)'/g, (all, val) => {
    if (!phraseKeys.has(val)) return all;
    if (all.includes("t('")) return all;
    return `label: t('${val.replace(/'/g, "\\'")}')`;
  });
  out = out.replace(/\blabel:\s*"([^"]+)"/g, (all, val) => {
    if (!phraseKeys.has(val)) return all;
    if (all.includes('t("') || all.includes("t('")) return all;
    return `label: t('${val.replace(/'/g, "\\'")}')`;
  });

  // Render-time chip labels from data objects defined at module scope
  out = out.replace(
    /\{((?:item|tab|filter|f|opt|option|row|card|chip|stage|s|btn|group|entry|q|section)\.label)\}/g,
    '{t($1)}',
  );

  // JSX text (chips, headers, short copy) when phrase exists in pack
  out = out.replace(/>([A-Za-z][A-Za-z0-9 /&.,'’+\-:→·%]{1,120})</g, (all, val) => {
    const trimmed = val.trim();
    if (!phraseKeys.has(trimmed)) return all;
    if (trimmed.startsWith('{') || trimmed.includes('{t(')) return all;
    return `>{t('${trimmed.replace(/'/g, "\\'")}')}<`;
  });

  // Bare string props still common on ListShell / forms
  out = out.replace(/\b(lede|title|eyebrow|placeholder)="([^"]{3,160})"/g, (all, attr, val) => {
    if (!phraseKeys.has(val)) return all;
    return `${attr}={t('${val.replace(/'/g, "\\'")}')}`;
  });

  // Avoid t(t(
  out = out.replace(/t\(t\(/g, 't(');
  return out;
}

let changed = 0;
for (const file of fs.readdirSync(screensDir).filter((f) => f.endsWith('.jsx'))) {
  const full = path.join(screensDir, file);
  let src = fs.readFileSync(full, 'utf8');
  const before = src;
  src = ensureImportAndHook(src);
  src = mapInsideExportFunction(src, wrapInBody);
  if (src !== before) {
    fs.writeFileSync(full, src);
    changed += 1;
    console.log('wired', file);
  }
}
console.log('files changed', changed);
