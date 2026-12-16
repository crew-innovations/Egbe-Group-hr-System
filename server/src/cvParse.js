import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /https?:\/\/[^\s)|]+|www\.[^\s)|]+/gi;
const LINKEDIN_RE = /\b(?:linkedin\.com\/in\/|linkedin\.com\/pub\/)[^\s)|]+/gi;

/** Section headers we look for (longest aliases first when matching). */
const SECTION_ALIASES = {
  summary: [
    'professional summary',
    'career objective',
    'career summary',
    'personal profile',
    'about me',
    'objective',
    'profile',
    'summary',
  ],
  skills: [
    'technical skills',
    'core competencies',
    'key skills',
    'skill set',
    'competencies',
    'technologies',
    'tools',
    'skills',
  ],
  experience: [
    'professional experience',
    'employment history',
    'work experience',
    'work history',
    'career history',
    'employment',
    'experience',
  ],
  education: [
    'academic background',
    'academic qualifications',
    'education and training',
    'education & training',
    'qualifications',
    'education',
    'academic',
  ],
  projects: [
    'personal projects',
    'key projects',
    'selected projects',
    'portfolio',
    'projects',
  ],
  languages: ['language skills', 'languages', 'language'],
  certifications: [
    'professional certifications',
    'licenses and certifications',
    'licences and certifications',
    'certifications',
    'certificates',
    'licences',
    'licenses',
    'courses',
  ],
};

const DEGREE_RE = /\b(bachelor|b\.?sc|b\.?eng|b\.?tech|b\.?a\b|master|m\.?sc|m\.?eng|m\.?ba|m\.?a\b|phd|doctorate|diploma|associate|high school|secondary|hnd|ond|bachelors|masters)\b/i;
const SCHOOL_RE = /\b(university|college|institute|school|academy|polytechnic)\b/i;
const DATE_TOKEN_RE = /\b((?:19|20)\d{2}|present|current|to\s+date|now)\b/i;
const ROLE_HINT_RE = /\b(engineer|developer|manager|analyst|consultant|specialist|coordinator|officer|executive|director|assistant|intern|supervisor|lead|architect|designer|accountant|teacher|nurse|technician|administrator|clerk|driver|operator)\b/i;

function countDigits(value) {
  return String(value || '').replace(/\D/g, '').length;
}

/**
 * Strip emails/URLs always. Phones only when they look like real phone numbers
 * (not year ranges like "2019 - 2023" which the old regex destroyed).
 */
function stripContactNoise(text) {
  return String(text || '')
    .replace(EMAIL_RE, ' ')
    .replace(LINKEDIN_RE, ' ')
    .replace(URL_RE, ' ')
    .replace(/(?:\+|00)\d{1,3}[\s().-]*(?:\d[\d\s().-]{6,}\d)/g, (match) => (
      countDigits(match) >= 9 ? ' ' : match
    ))
    .replace(/(?:^|[^\d])((?:\(?0\d{1,4}\)?[\s.-]*)?\d{3,4}[\s.-]\d{3,4}(?:[\s.-]\d{2,4})?)(?!\d)/g, (full, phone) => (
      countDigits(phone) >= 9 ? full.replace(phone, ' ') : full
    ))
    .replace(/\b(mobile|tel|phone|email|e-mail|address|linkedin|github|skype)\s*[:#-]?\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Insert newlines before known section headers when PDF text arrives as one blob. */
function breakOnSectionHeaders(text) {
  let out = String(text || '').replace(/\r/g, '\n');
  const headers = Object.values(SECTION_ALIASES).flat().sort((a, b) => b.length - a.length);
  // Never mid-split on short words like "experience" / "profile" (they appear in sentences).
  const breakable = headers.filter((header) => header.includes(' ') || header.length >= 12);
  for (const header of breakable) {
    const escaped = header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const re = new RegExp(
      `(^|[^A-Za-z])(${escaped})(?=\\s*[:\\-–—]?\\s*(?:\\n|$|[A-Z0-9]))`,
      'gim',
    );
    out = out.replace(re, (full, pre, label) => {
      if (pre === '\n' || pre === '') return full;
      return `${pre}\n${label}`;
    });
  }
  // Single-word headers (Title/ALL CAPS only). Skip Experience/Summary/Profile — those
  // appear inside multi-word headers ("Work Experience") and in prose.
  const singles = ['Education', 'EDUCATION', 'Skills', 'SKILLS', 'Projects', 'PROJECTS', 'Languages', 'LANGUAGES', 'Certifications', 'CERTIFICATIONS', 'Objective', 'OBJECTIVE'];
  for (const header of singles) {
    const escaped = header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^A-Za-z])(${escaped})(?=\\s*[:\\-–—]?\\s*(?:\\n|$|[A-Z0-9]))`, 'g');
    out = out.replace(re, (full, pre, label) => {
      if (pre === '\n' || pre === '') return full;
      return `${pre}\n${label}`;
    });
  }
  out = out.replace(/([a-z0-9.])\s{2,}([A-Z][A-Z\s&/]{3,40})\b/g, '$1\n$2');
  return out;
}

function normalizeLines(text) {
  return breakOnSectionHeaders(text)
    .replace(/[ \t]+/g, ' ')
    .split(/\n+/)
    .map((line) => line.replace(/^[\s•·●▪►▶*-]+/, '').trim())
    .filter(Boolean);
}

function cleanHeaderLabel(line) {
  return String(line || '')
    .toLowerCase()
    .replace(/[^a-z0-9&\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchSectionKey(line) {
  const cleaned = cleanHeaderLabel(line);
  if (!cleaned) return null;
  // Prefer exact / prefix header matches at the start of the line (content may follow on same line).
  for (const [key, aliases] of Object.entries(SECTION_ALIASES)) {
    for (const alias of aliases) {
      if (cleaned === alias) return { key, alias };
      if (cleaned.startsWith(`${alias} `)) {
        const rest = cleaned.slice(alias.length).trim();
        // Single-word aliases need a short/structured leftover, otherwise it's prose
        // ("years of experience delivering infrastructure…").
        if (!alias.includes(' ')) {
          const restWords = rest.split(/\s+/).filter(Boolean);
          if (restWords.length > 8 && !DEGREE_RE.test(rest) && !ROLE_HINT_RE.test(rest) && !/\b(?:19|20)\d{2}\b/.test(rest)) {
            continue;
          }
          if (restWords.length > 12) continue;
        }
        return { key, alias };
      }
    }
  }
  return null;
}

function sectionKeyOnly(line) {
  const hit = matchSectionKey(line);
  return hit ? hit.key : null;
}

/** If "Work Experience Senior Engineer …" is one line, return leftover content after the header. */
function contentAfterSectionHeader(line, alias) {
  if (!alias) return '';
  const raw = String(line || '');
  const re = new RegExp(`^\\s*${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\s*[:\\-–—]?\\s*`, 'i');
  const rest = raw.replace(re, '').trim();
  if (!rest || cleanHeaderLabel(rest) === cleanHeaderLabel(alias)) return '';
  return rest;
}

function isLikelyContactOrNameLine(line, index) {
  const raw = String(line || '');
  if (EMAIL_RE.test(raw)) {
    EMAIL_RE.lastIndex = 0;
    return true;
  }
  if (URL_RE.test(raw) || LINKEDIN_RE.test(raw)) {
    URL_RE.lastIndex = 0;
    LINKEDIN_RE.lastIndex = 0;
    return true;
  }
  const digits = countDigits(raw);
  if (digits >= 9 && /[\d+][\d\s().-]{7,}\d/.test(raw) && !DATE_TOKEN_RE.test(raw)) return true;
  if (index < 3 && raw.length <= 48 && !sectionKeyOnly(raw) && !DATE_TOKEN_RE.test(raw) && !DEGREE_RE.test(raw) && !ROLE_HINT_RE.test(raw)) {
    // Typical CV name line: 2–4 capitalized words, little punctuation
    const parts = raw.split(/\s+/);
    if (parts.length >= 2 && parts.length <= 5 && parts.every((p) => /^[A-Za-z'’-]+$/.test(p))) return true;
  }
  return false;
}

function stripLeadingIdentity(lines) {
  const out = [];
  let seenContent = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!seenContent && isLikelyContactOrNameLine(line, i)) continue;
    if (sectionKeyOnly(line)) seenContent = true;
    else if (!isLikelyContactOrNameLine(line, i)) seenContent = true;
    out.push(line);
  }
  return out;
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
    const hit = matchSectionKey(line);
    if (hit) {
      current = hit.key;
      const rest = contentAfterSectionHeader(line, hit.alias);
      if (rest) sections[current].push(rest);
      continue;
    }
    sections[current].push(line);
  }
  return sections;
}

function bulletsFrom(lines) {
  return lines
    .map((line) => line.replace(/^[-*•·]+\s*/, '').trim())
    .map((line) => stripContactNoise(line))
    .filter(Boolean);
}

function parseSkillList(lines) {
  const joined = lines.join(' | ');
  const parts = joined
    .split(/[,|;/•·]|(?:\s{2,})|(?:\s+[-–—]\s+)/)
    .map((part) => stripContactNoise(part))
    .filter((part) => {
      if (!part || part.length < 2 || part.length > 70) return false;
      if (sectionKeyOnly(part)) return false;
      if (/^(professional|personal|work|key|core|technical)$/i.test(part)) return false;
      if (/^\d{4}$/.test(part)) return false;
      return true;
    });
  return [...new Set(parts)].slice(0, 50);
}

function looksLikeJobOrEduHeader(line) {
  if (!line || line.length < 3) return false;
  if (sectionKeyOnly(line)) return false;
  const hasDate = DATE_TOKEN_RE.test(line) || /\b(19|20)\d{2}\s*[-–—to]+\s*((?:19|20)\d{2}|present|current)\b/i.test(line);
  const hasSep = /[|·•]/.test(line) || /\s[-–—]\s/.test(line);
  const hasRole = ROLE_HINT_RE.test(line);
  const hasEdu = DEGREE_RE.test(line) || SCHOOL_RE.test(line);
  // Title-ish short line followed by dates elsewhere is handled by block parser
  if (hasDate && (hasSep || hasRole || hasEdu || /[A-Za-z]{3,}/.test(line))) return true;
  if (hasEdu && line.length < 120) return true;
  if (hasRole && hasSep) return true;
  return false;
}

function splitTitleCompany(line) {
  const cleaned = stripContactNoise(line);
  let title = cleaned;
  let company = '';
  let dates = '';
  let trailing = '';
  const dateMatch = cleaned.match(/\b((?:19|20)\d{2}\s*[-–—/\s to]+\s*(?:(?:19|20)\d{2}|present|current|to\s+date|now)|(?:19|20)\d{2})\b/i);
  if (dateMatch) {
    // Prefer a range when the next tokens continue the date
    const from = dateMatch.index;
    const range = cleaned.slice(from).match(/^\s*((?:19|20)\d{2}\s*[-–—/\s to]+\s*(?:(?:19|20)\d{2}|present|current|to\s+date|now)|(?:19|20)\d{2}|present|current)\b/i);
    dates = (range ? range[1] : dateMatch[1]).trim();
    const end = from + (range ? range[0].length : dateMatch[0].length);
    title = cleaned.slice(0, from).replace(/[|·•,/-]+\s*$/, '').trim() || cleaned;
    trailing = cleaned.slice(end).replace(/^[|·•,/-]\s*/, '').trim();
  }
  const parts = title.split(/\s*[|·•]\s*|\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    title = parts[0];
    company = parts.slice(1).join(' — ');
  }
  return { title, company, dates, trailing };
}

/** Split dense lines that pack multiple "Title | Company | YYYY - YYYY" jobs on one line. */
function expandDenseLines(lines) {
  const out = [];
  // Only split when a clear second " | … | 20xx" job starts after whitespace.
  const jobSplit = /\s+(?=[A-Z][^|]{2,50}\|\s*[^|]{2,50}\|\s*(?:19|20)\d{2}\b)/;
  for (const line of lines) {
    const pipeJobs = (String(line).match(/\|/g) || []).length;
    if (pipeJobs >= 4) {
      const chunks = String(line).split(jobSplit).map((p) => p.trim()).filter(Boolean);
      if (chunks.length > 1) {
        out.push(...chunks);
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

function parseDatedBlocks(lines, { educationMode = false } = {}) {
  const blocks = [];
  let current = null;
  lines = expandDenseLines(lines);

  function pushCurrent() {
    if (!current) return;
    const title = stripContactNoise(current.title);
    const company = stripContactNoise(current.company);
    const dates = stripContactNoise(current.dates);
    const bullets = (current.bullets || []).map(stripContactNoise).filter(Boolean).slice(0, 14);
    if (!title && !company && !bullets.length) return;
    blocks.push({
      title: title || company || (educationMode ? 'Education' : 'Role'),
      company: company && company !== title ? company : '',
      school: educationMode ? (company || '') : '',
      dates,
      bullets,
    });
    current = null;
  }

  for (const line of lines) {
    const header = looksLikeJobOrEduHeader(line);
    if (header) {
      // New block when we already have content, or starting fresh
      if (current && (current.bullets.length || current.title)) pushCurrent();
      const parts = splitTitleCompany(line);
      current = {
        title: parts.title,
        company: parts.company,
        dates: parts.dates,
        bullets: parts.trailing ? [parts.trailing] : [],
      };
      continue;
    }
    if (!current) {
      current = { title: stripContactNoise(line), company: '', dates: '', bullets: [] };
      continue;
    }
    // Second line often company / school when header had only title + dates
    if (!current.company && !current.bullets.length && line.length < 90 && !/^[-*•]/.test(line) && !DATE_TOKEN_RE.test(line)) {
      const maybeOrg = SCHOOL_RE.test(line) || (!educationMode && /[A-Za-z]{3,}/.test(line) && !ROLE_HINT_RE.test(line));
      if (educationMode ? SCHOOL_RE.test(line) || /[A-Za-z]/.test(line) : maybeOrg) {
        current.company = stripContactNoise(line);
        continue;
      }
    }
    current.bullets.push(stripContactNoise(line.replace(/^[-*•·]+\s*/, '')));
  }
  pushCurrent();
  return blocks.slice(0, 16);
}

function guessYears(text) {
  const match = String(text || '').match(/(\d{1,2})\+?\s*(?:\+?\s*)?(?:years?|yrs?)\b/i);
  return match ? match[1] : '';
}

function guessLocation(lines) {
  const headerLines = [];
  for (const line of lines.slice(0, 12)) {
    if (sectionKeyOnly(line)) break;
    headerLines.push(line);
  }
  for (const line of headerLines) {
    if (/,/.test(line) && (line.match(/,/g) || []).length >= 3) continue; // skill lists
    const m = String(line).match(/\b([A-Za-z .'-]+,\s*(?:UAE|USA|UK|[A-Z][a-zA-Z .'-]{2,}))\b/);
    if (!m) continue;
    const cleaned = stripContactNoise(m[1]);
    if (cleaned.length >= 5 && cleaned.length <= 60 && !/AutoCAD|Excel|Revit/i.test(cleaned)) return cleaned;
  }
  return '';
}

/**
 * When section headers were missing, recover experience/education from free text.
 */
function heuristicBlocks(lines, mode) {
  const picked = [];
  let capture = false;
  let buf = [];
  for (const line of lines) {
    const isHeader = mode === 'education'
      ? (DEGREE_RE.test(line) || SCHOOL_RE.test(line))
      : (looksLikeJobOrEduHeader(line) || ROLE_HINT_RE.test(line));
    if (isHeader) {
      if (buf.length) {
        picked.push(...buf);
        buf = [];
      }
      capture = true;
      buf.push(line);
      continue;
    }
    if (capture) {
      if (sectionKeyOnly(line)) {
        picked.push(...buf);
        buf = [];
        capture = false;
        continue;
      }
      buf.push(line);
      if (buf.length > 14) {
        picked.push(...buf);
        buf = [];
        capture = false;
      }
    }
  }
  if (buf.length) picked.push(...buf);
  return parseDatedBlocks(picked, { educationMode: mode === 'education' });
}

/** Format structured blocks like a CV: heading lines + bullet points. */
export function formatBlocksAsText(blocks) {
  return (blocks || [])
    .map((item) => {
      const title = String(item.title || item.degree || item.name || '').trim();
      const org = String(item.company || item.school || '').trim();
      const dates = String(item.dates || '').trim();
      const heading = [title, org].filter(Boolean).join(' — ');
      const lines = [];
      if (heading) lines.push(heading);
      if (dates) lines.push(dates);
      const bullets = Array.isArray(item.bullets) ? item.bullets : [];
      for (const bullet of bullets) {
        const text = String(bullet || '').trim();
        if (!text) continue;
        lines.push(text.startsWith('•') || text.startsWith('-') || text.startsWith('*')
          ? text.replace(/^[-*•·]\s*/, '• ')
          : `• ${text}`);
      }
      return lines.join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Parse CV-style textarea text back into structured blocks
 * (heading, optional dates line, bullet lines).
 */
export function parseBlocksFromText(text) {
  const raw = String(text || '').replace(/\r/g, '\n').trim();
  if (!raw) return [];
  const chunks = raw.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean);
  const blocks = [];
  for (const chunk of chunks) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let title = lines[0];
    let company = '';
    let dates = '';
    let bulletStart = 1;
    const headParts = title.split(/\s+[—–-]\s+/).map((p) => p.trim()).filter(Boolean);
    if (headParts.length >= 2 && !/^[-*•]/.test(lines[0])) {
      title = headParts[0];
      company = headParts.slice(1).join(' — ');
    }
    if (lines[1] && DATE_TOKEN_RE.test(lines[1]) && lines[1].length < 60 && !/^[-*•]/.test(lines[1])) {
      dates = lines[1];
      bulletStart = 2;
    }
    const bullets = lines.slice(bulletStart)
      .map((line) => line.replace(/^[-*•·]+\s*/, '').trim())
      .filter(Boolean);
    blocks.push({
      title: title.replace(/^[-*•·]+\s*/, ''),
      company,
      school: company,
      dates,
      bullets,
    });
  }
  return blocks.slice(0, 16);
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
  return buffer.toString('utf8');
}

/**
 * Parse a CV file into structured anonymous-safe fields (no name/contact).
 */
export async function parseCvFile(filePath) {
  const raw = await extractTextFromFile(filePath);
  return parseCvText(raw);
}

/**
 * Pure-text entry point (also used by tests).
 */
export function parseCvText(rawText) {
  const raw = String(rawText || '');
  const lines = stripLeadingIdentity(normalizeLines(raw));
  const sections = splitSections(lines);

  const summarySource = sections.summary.length
    ? sections.summary
    : lines.filter((line) => !sectionKeyOnly(line)).slice(0, 8);

  let experience = parseDatedBlocks(sections.experience);
  let education = parseDatedBlocks(sections.education, { educationMode: true });
  let projects = parseDatedBlocks(sections.projects);
  let skills = parseSkillList(sections.skills);
  let languages = parseSkillList(sections.languages);
  let certifications = parseSkillList(sections.certifications);

  if (!experience.length) {
    experience = heuristicBlocks(
      sections.experience.length ? sections.experience : [...sections.other, ...sections.summary],
      'experience',
    );
  }
  if (!education.length) {
    education = heuristicBlocks(
      sections.education.length ? sections.education : [...sections.other, ...lines],
      'education',
    );
  }
  if (!skills.length) {
    const skillPool = sections.skills.length
      ? sections.skills
      : lines.filter((line) => /skills|competenc|technolog|tools/i.test(line) || /,/.test(line)).slice(0, 30);
    skills = parseSkillList(skillPool);
  }
  if (!projects.length && sections.other.length) {
    const projectLines = lines.filter((line) => /project/i.test(line));
    if (projectLines.length) projects = parseDatedBlocks(projectLines);
  }

  const summaryLines = bulletsFrom(summarySource)
    .filter((line) => !looksLikeJobOrEduHeader(line) || summarySource === sections.summary)
    .slice(0, 8);
  const summary = summaryLines.length > 1
    ? summaryLines.map((line) => (line.startsWith('•') ? line : line)).join('\n')
    : (summaryLines[0] || '');

  const scrubbedForMeta = stripContactNoise(raw);
  const profile = {
    summary: stripContactNoise(summary),
    skills,
    experience,
    education,
    projects,
    languages,
    certifications,
    yearsExperience: guessYears(raw),
    location: guessLocation(normalizeLines(raw)),
    availability: '',
    expectedSalary: '',
    previousIndustries: '',
    recruiterSummary: '',
  };

  profile.experienceText = formatBlocksAsText(profile.experience);
  profile.educationText = formatBlocksAsText(profile.education);
  profile.skillsText = Array.isArray(profile.skills) ? profile.skills.join(', ') : '';
  profile.projectsText = formatBlocksAsText(profile.projects);

  return {
    profile,
    meta: {
      chars: scrubbedForMeta.length,
      lines: lines.length,
      empty: scrubbedForMeta.length < 40,
      sectionsFound: Object.entries(sections)
        .filter(([key, val]) => key !== 'other' && val.length)
        .map(([key]) => key),
      warning: scrubbedForMeta.length < 40
        ? 'Little or no text extracted. Image-only scans need manual entry.'
        : (!profile.experience.length && !profile.education.length
          ? 'Could not detect experience/education headings. Review and fill those fields manually.'
          : ''),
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

  const experience = Array.isArray(parsedProfile?.experience)
    ? parsedProfile.experience
    : (Array.isArray(base.experience) ? base.experience : null);
  const education = Array.isArray(parsedProfile?.education)
    ? parsedProfile.education
    : (Array.isArray(base.education) ? base.education : null);
  const projects = Array.isArray(parsedProfile?.projects)
    ? parsedProfile.projects
    : (Array.isArray(base.projects) ? base.projects : null);
  const skills = Array.isArray(parsedProfile?.skills)
    ? parsedProfile.skills
    : (Array.isArray(base.skills) ? base.skills : null);

  return {
    summary: stripContactNoise(base.summary || base.recruiterSummary || ''),
    recruiterSummary: stripContactNoise(base.recruiterSummary || base.summary || ''),
    skills: skills
      ? skills.map(stripContactNoise).filter(Boolean)
      : stripContactNoise(base.skills || base.skillsText || ''),
    experience: experience || stripContactNoise(base.experience || base.experienceText || ''),
    education: education || stripContactNoise(base.education || base.educationText || ''),
    projects: projects || stripContactNoise(base.projects || base.projectsText || ''),
    languages: base.languages || [],
    certifications: base.certifications || [],
    yearsExperience: base.yearsExperience || '',
    location: stripContactNoise(base.location || ''),
    availability: stripContactNoise(base.availability || ''),
    expectedSalary: stripContactNoise(base.expectedSalary || ''),
    previousIndustries: stripContactNoise(base.previousIndustries || ''),
    experienceText: stripContactNoise(base.experienceText || (experience ? formatBlocksAsText(experience) : '')),
    educationText: stripContactNoise(base.educationText || (education ? formatBlocksAsText(education) : '')),
    skillsText: stripContactNoise(base.skillsText || (skills ? skills.join(', ') : '')),
  };
}
