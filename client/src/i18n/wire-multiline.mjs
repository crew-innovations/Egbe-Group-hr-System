/**
 * Wrap multiline JSX text nodes with t('…') when the phrase is in ar.json.
 * Also wrap remaining Search labels and common th/td headers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const screensDir = path.resolve(here, '../screens');
const ar = JSON.parse(fs.readFileSync(path.join(here, 'ar.json'), 'utf8'));
const phraseKeys = new Set(
  Object.keys(ar).filter((k) => !k.includes('.') && /[A-Za-z]/.test(k) && k.length >= 2 && k.length <= 160),
);

function escapeQuote(s) {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

let filesChanged = 0;
for (const file of fs.readdirSync(screensDir).filter((f) => f.endsWith('.jsx'))) {
  const full = path.join(screensDir, file);
  let src = fs.readFileSync(full, 'utf8');
  const before = src;

  // Multiline: >\n  English text\n<
  src = src.replace(/>\s*\n(\s*)([A-Za-z][A-Za-z0-9 /&.,'’+\-:→·%?]{1,120})\s*\n(\s*)</g, (all, indent, text, closeIndent) => {
    const trimmed = text.trim();
    if (!phraseKeys.has(trimmed)) return all;
    if (trimmed.includes('{') || trimmed.includes('<')) return all;
    return `>\n${indent}{t('${escapeQuote(trimmed)}')}\n${closeIndent}<`;
  });

  // <label>Search → <label>{t('Search')}
  src = src.replace(/<label>Search(\s*\n|\s*<)/g, "<label>{t('Search')}$1");

  // bare th headers still English on one line
  src = src.replace(/<th>([A-Za-z][A-Za-z0-9 /&.,'’+\-]{1,40})<\/th>/g, (all, val) => {
    if (!phraseKeys.has(val)) return all;
    if (val.includes('{')) return all;
    return `<th>{t('${escapeQuote(val)}')}</th>`;
  });

  // empty-card / hint / lede bare text on one line inside tags
  src = src.replace(/<(div|p|small|span|strong|h[1-6]|button|option|label|th|td)([^>]*)>([A-Za-z][A-Za-z0-9 /&.,'’+\-:→·%?]{2,120})<\/\1>/g, (all, tag, attrs, text) => {
    if (attrs.includes('className="sr-only"') || attrs.includes("className='sr-only'")) return all;
    if (!phraseKeys.has(text)) return all;
    if (text.includes('{') || text.includes('t(')) return all;
    return `<${tag}${attrs}>{t('${escapeQuote(text)}')}</${tag}>`;
  });

  src = src.replace(/t\(t\(/g, 't(');

  if (src !== before) {
    fs.writeFileSync(full, src);
    filesChanged += 1;
    console.log('wired', file);
  }
}
console.log('files changed', filesChanged);
