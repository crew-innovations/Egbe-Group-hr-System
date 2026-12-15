import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const URL_RE = /https?:\/\/[^\s)]+|www\.[^\s)]+/gi;

const SECTION_ALIASES = {
  summary: ['summary', 'profile', 'objective', 'about me', 'professional summary', 'career objective'],
  skills: ['skills', 'technical skills', 'key skills', 'core competencies', 'competencies', 'technologies'],
  experience: ['experience', 'work experience', 'employment', 'professional experience', 'work history', 'career history'],
  education: ['education', 'academic', 'qualifications', 'academic background'],
  projects: ['projects', 'key projects', 'personal projects', 'portfolio'],
  languages: ['languages', 'language skills'],
  certifications: ['certifications', 'certificates', 'licences', 'licenses', 'courses'],
};

function normalizeLines(text) {
  return String(text || '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function stripContactNoise(text) {
  return String(text || '')
    .replace(EMAIL_RE, ' ')
    .replace(PHONE_RE, ' ')
    .replace(URL_RE, ' ')
    .replace(/\b(mobile|tel|phone|email|e-mail|address|linkedin|github)\s*[:#-]?\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function matchSectionKey(line) {
  const cleaned = line.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 48) return null;
  for (const [key, aliases] of Object.entries(SECTION_ALIASES)) {
    if (aliases.some((alias) => cleaned === alias || cleaned.startsWith(`${alias} `))) return key;
  }
  return null;
}

function splitSections(lines) {
  const sections = {
    summary: [],
    skills: [],
    experience: [],
    education: [],
    projects: [],
    languages: [],
    certifications: [],
    other: [],
  };
  let current = 'other';
  for (const line of lines) {
    const key = matchSectionKey(line);
    if (key) {
      current = key;
      continue;
    }
    sections[current].push(line);
  }
  return sections;
}

function bulletsFrom(lines) {
  return lines
    .map((line) => line.replace(/^[-*•·]+\s*/, '').trim())
    .filter(Boolean)
    .map(stripContactNoise)
    .filter(Boolean);
}

function parseSkillList(lines) {
  const joined = lines.join(' ');
  const parts = joined
    .split(/[,|;/•·]|(?:\s{2,})/)
    .map((part) => stripContactNoise(part))
    .filter((part) => part && part.length > 1 && part.length < 60);
  return [...new Set(parts)].slice(0, 40);
}

function parseDatedBlocks(lines) {
  const blocks = [];
  let current = null;
  for (const line of lines) {
    const looksHeader = /[A-Za-z].{2,}/.test(line)
      && (/\b(19|20)\d{2}\b/.test(line) || /present|current|to\s+date/i.test(line) || line.includes('|') || line.includes('—') || line.includes('-'));
    if (looksHeader && (!current || (current.bullets || []).length)) {
      if (current) blocks.push(current);
      const cleaned = stripContactNoise(line);
      current = { title: cleaned, company: '', dates: '', bullets: [] };
      const dateMatch = cleaned.match(/((?:19|20)\d{2}.*)$/);
      if (dateMatch) {
        current.dates = dateMatch[1].trim();
        current.title = cleaned.slice(0, dateMatch.index).replace(/[|·•-]+\s*$/, '').trim() || cleaned;
      }
      continue;
    }
    if (!current) {
      current = { title: stripContactNoise(line), company: '', dates: '', bullets: [] };
      continue;
    }
    current.bullets.push(stripContactNoise(line));
  }
  if (current) blocks.push(current);
  return blocks.slice(0, 12).map((block) => ({
    title: block.title || '',
    company: block.company || '',
    dates: block.dates || '',
    bullets: (block.bullets || []).filter(Boolean).slice(0, 8),
  }));
}

function guessYears(text) {
  const match = String(text || '').match(/(\d{1,2})\+?\s*(?:\+?\s*)?(?:years?|yrs?)/i);
  return match ? match[1] : '';
}

async function extractTextFromFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const buffer = await fs.readFile(filePath);
  if (ext === '.docx' || ext === '.doc') {
    try {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      return String(result?.value || '');
    } catch (err) {
      throw new Error(`Could not read Word CV (${err.message}).`);
    }
  }
  if (ext === '.pdf' || !ext) {
    try {
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const result = await parser.getText();
        return String(result?.text || '');
      } finally {
        await parser.destroy().catch(() => {});
      }
    } catch (err) {
      throw new Error(`Could not read PDF CV (${err.message}).`);
    }
  }
  // Plain text fallback
  return buffer.toString('utf8');
}

/**
 * Parse a CV file into structured anonymous-safe fields (no name/contact).
 */
export async function parseCvFile(filePath) {
  const raw = await extractTextFromFile(filePath);
  const scrubbed = stripContactNoise(raw);
  const lines = normalizeLines(scrubbed);
  const sections = splitSections(lines);

  const summaryLines = sections.summary.length
    ? sections.summary
    : lines.slice(0, 6);

  const profile = {
    summary: bulletsFrom(summaryLines).slice(0, 6).join(' '),
    skills: parseSkillList(sections.skills.length ? sections.skills : []),
    experience: parseDatedBlocks(sections.experience),
    education: parseDatedBlocks(sections.education),
    projects: parseDatedBlocks(sections.projects),
    languages: parseSkillList(sections.languages),
    certifications: parseSkillList(sections.certifications),
    yearsExperience: guessYears(scrubbed),
    location: '',
    availability: '',
    expectedSalary: '',
    previousIndustries: '',
    recruiterSummary: '',
  };

  // Flatten helpers for older UI fields
  if (!profile.skills.length && sections.other.length) {
    profile.skills = parseSkillList(sections.other.slice(0, 20));
  }
  profile.experienceText = profile.experience
    .map((item) => [item.title, item.dates, ...(item.bullets || [])].filter(Boolean).join(' — '))
    .join('\n');
  profile.educationText = profile.education
    .map((item) => [item.title, item.dates].filter(Boolean).join(' — '))
    .join('\n');
  profile.skillsText = Array.isArray(profile.skills) ? profile.skills.join(', ') : '';

  return {
    profile,
    meta: {
      chars: scrubbed.length,
      lines: lines.length,
      empty: scrubbed.length < 40,
      warning: scrubbed.length < 40
        ? 'Little or no text extracted. Image-only scans need manual entry.'
        : '',
    },
  };
}

/**
 * Build anonymous profile for client share: strip identity keys and prefer structured fields.
 */
export function toAnonymousShareProfile(parsedProfile, extras = {}) {
  const base = { ...(parsedProfile || {}), ...(extras || {}) };
  delete base.name;
  delete base.fullName;
  delete base.firstName;
  delete base.lastName;
  delete base.email;
  delete base.phone;
  delete base.mobile;
  delete base.address;
  delete base.linkedin;
  delete base.github;
  delete base.contact;
  return {
    summary: stripContactNoise(base.summary || base.recruiterSummary || ''),
    recruiterSummary: stripContactNoise(base.recruiterSummary || base.summary || ''),
    skills: Array.isArray(base.skills) ? base.skills.map(stripContactNoise).filter(Boolean) : stripContactNoise(base.skills || base.skillsText || ''),
    experience: Array.isArray(base.experience) ? base.experience : stripContactNoise(base.experience || base.experienceText || ''),
    education: Array.isArray(base.education) ? base.education : stripContactNoise(base.education || base.educationText || ''),
    projects: Array.isArray(base.projects) ? base.projects : stripContactNoise(base.projects || ''),
    languages: base.languages || [],
    certifications: base.certifications || [],
    yearsExperience: base.yearsExperience || '',
    location: stripContactNoise(base.location || ''),
    availability: stripContactNoise(base.availability || ''),
    expectedSalary: stripContactNoise(base.expectedSalary || ''),
    previousIndustries: stripContactNoise(base.previousIndustries || ''),
  };
}
