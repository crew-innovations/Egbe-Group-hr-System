import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import ar from './ar.json';
import en from './en.json';

const packs = { en, ar };
const I18nContext = createContext(null);

function readLocale() {
  try {
    const stored = localStorage.getItem('egbe-lang');
    if (stored === 'ar' || stored === 'en') return stored;
  } catch {
    /* ignore */
  }
  return 'en';
}

function format(template, vars) {
  if (!vars || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (_, key) => (
    vars[key] == null ? `{${key}}` : String(vars[key])
  ));
}

function translate(locale, key, fallback = '', vars) {
  const dict = packs[locale] || packs.en;
  const enDict = packs.en;
  let text = dict[key];
  if (text == null && fallback) text = dict[fallback];
  if (text == null && enDict[key] != null) {
    const enText = enDict[key];
    text = locale === 'en' ? enText : (dict[enText] != null ? dict[enText] : enText);
  }
  if (text == null) {
    if (locale === 'en') text = fallback || key;
    else text = (fallback && dict[fallback] != null) ? dict[fallback] : (fallback || key);
  }
  return format(text, vars);
}

export function I18nProvider({ children }) {
  const [locale, setLocaleState] = useState(readLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('egbe-lang', locale);
    } catch {
      /* ignore */
    }
  }, [locale]);

  const value = useMemo(() => {
    function t(key, fallbackOrVars, maybeVars) {
      const fallback = typeof fallbackOrVars === 'string' ? fallbackOrVars : '';
      const vars = typeof fallbackOrVars === 'object' && fallbackOrVars ? fallbackOrVars : maybeVars;
      return translate(locale, key, fallback, vars);
    }
    function setLocale(next) {
      if (next === 'ar' || next === 'en') setLocaleState(next);
    }
    return {
      locale,
      setLocale,
      t,
      dir: locale === 'ar' ? 'rtl' : 'ltr',
      dateLocale: locale === 'ar' ? 'ar-AE' : 'en-GB',
    };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'en',
      setLocale: () => {},
      t: (key, fallbackOrVars, maybeVars) => {
        const fallback = typeof fallbackOrVars === 'string' ? fallbackOrVars : '';
        const vars = typeof fallbackOrVars === 'object' && fallbackOrVars ? fallbackOrVars : maybeVars;
        return translate('en', key, fallback, vars);
      },
      dir: 'ltr',
      dateLocale: 'en-GB',
    };
  }
  return ctx;
}

const STATUS_PHRASES = {
  pending: 'Pending',
  approved: 'Approved',
  refused: 'Rejected',
  rejected: 'Rejected',
  decided: 'Decided',
  draft: 'Draft',
  locked: 'Locked',
  paid: 'Paid',
  unpaid: 'Unpaid',
  open: 'Open',
  closed: 'Closed',
  active: 'Active',
  inactive: 'Inactive',
  expired: 'Expired',
  terminated: 'Terminated',
  current: 'Current',
  new: 'New',
  screening: 'Screened',
  interview: 'Interview',
  offer: 'Offer',
  hold: 'On hold',
  placed: 'Hired',
  hired: 'Hired',
  converted: 'Converted',
  ready: 'Ready',
  blocked: 'Blocked',
  accepted: 'Accepted',
  declined: 'Declined',
  completed: 'Completed',
  incomplete: 'Incomplete',
  finished: 'Finished',
  assigned: 'Assigned',
  unassigned: 'Unassigned',
  prospect: 'Prospect',
  on_hold: 'On hold',
  credit_stop: 'Credit stop',
  docs_pending: 'Docs pending',
  under_review: 'Under review',
  verified: 'Verified',
  paid_leave: 'Paid leave',
  unpaid_leave: 'Unpaid leave',
};

/** Translate DB/status codes and English chip labels. */
export function statusLabel(t, status) {
  if (status == null || status === '') return '—';
  const raw = String(status);
  const mapped = STATUS_PHRASES[raw] || STATUS_PHRASES[raw.toLowerCase()] || raw.replace(/_/g, ' ');
  return t(mapped);
}

export function LangToggle({ className = '' }) {
  const { locale, setLocale, t } = useT();
  return (
    <label className={`lang-toggle ${className}`.trim()}>
      <span className="sr-only">{t('nav.language')}</span>
      <select
        aria-label={t('nav.language')}
        value={locale}
        onChange={(event) => setLocale(event.target.value)}
      >
        <option value="en">{t('lang.en')}</option>
        <option value="ar">{t('lang.ar')}</option>
      </select>
    </label>
  );
}
