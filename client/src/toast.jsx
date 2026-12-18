import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';

const ToastContext = createContext(null);

let idSeq = 0;
const EXIT_MS = 260;
const LIFETIME = { error: 7000, info: 4500, success: 4000 };

const ICONS = {
  success: (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
  ),
  error: (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5.5v5.5M10 14.2v.3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
  ),
  info: (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 9v5.5M10 5.8v.3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
  ),
};

const TITLES = { success: 'Done', error: 'Something needs attention', info: 'Note' };

export function ToastProvider({ children }) {
  const [items, setItemsState] = useState([]);
  const itemsRef = useRef([]);
  const timers = useRef(new Map());

  const setItems = useCallback((next) => {
    itemsRef.current = next;
    setItemsState(next);
  }, []);

  const remove = useCallback((id) => {
    setItems(itemsRef.current.filter((row) => row.id !== id));
  }, [setItems]);

  const dismiss = useCallback((id) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    if (!itemsRef.current.some((row) => row.id === id)) return;
    // Play the slide-out, then drop it.
    setItems(itemsRef.current.map((row) => (row.id === id ? { ...row, leaving: true } : row)));
    setTimeout(() => remove(id), EXIT_MS);
  }, [remove, setItems]);

  const schedule = useCallback((id, tone) => {
    const old = timers.current.get(id);
    if (old) clearTimeout(old);
    timers.current.set(id, setTimeout(() => dismiss(id), LIFETIME[tone] || 4500));
  }, [dismiss]);

  const push = useCallback((tone, text) => {
    const message = String(text || '').trim();
    if (!message) return;
    // Same message already on screen: keep one box and restart its timer instead of stacking duplicates.
    const same = itemsRef.current.find((row) => !row.leaving && row.tone === tone && row.message === message);
    if (same) {
      schedule(same.id, tone);
      return;
    }
    const id = ++idSeq;
    const next = [...itemsRef.current, { id, tone, message }];
    // Keep at most 4 visible; the oldest leave first.
    const trimmed = next.length > 4 ? next.slice(next.length - 4) : next;
    next.filter((row) => !trimmed.includes(row)).forEach((row) => {
      const t = timers.current.get(row.id);
      if (t) clearTimeout(t);
      timers.current.delete(row.id);
    });
    setItems(trimmed);
    schedule(id, tone);
  }, [schedule, setItems]);

  useEffect(() => () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current.clear();
  }, []);

  const api = useMemo(() => ({
    success: (text) => push('success', text),
    info: (text) => push('info', text),
    error: (text) => push('error', text),
    dismiss,
  }), [push, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {items.map((item) => (
          <div
            key={item.id}
            className={`toast-item toast-${item.tone}${item.leaving ? ' toast-leaving' : ''}`}
            role={item.tone === 'error' ? 'alert' : 'status'}
            onMouseEnter={() => { const t = timers.current.get(item.id); if (t) clearTimeout(t); }}
            onMouseLeave={() => { if (!item.leaving) schedule(item.id, item.tone); }}
          >
            <span className="toast-icon">{ICONS[item.tone] || ICONS.info}</span>
            <div className="toast-body">
              <strong className="toast-title">{TITLES[item.tone] || TITLES.info}</strong>
              <span className="toast-text">{item.message}</span>
            </div>
            <button type="button" className="toast-close" onClick={() => dismiss(item.id)} aria-label="Dismiss notification">
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      success: () => {},
      info: () => {},
      error: () => {},
      dismiss: () => {},
    };
  }
  return ctx;
}

/**
 * Shows a screen's error / success text as a top-right popup instead of an inline banner.
 * Renders nothing in the page. Fires again whenever the text changes.
 */
export function Notice({ error, success, info, onShown }) {
  const toast = useToast();
  // onShown lets a screen reset its message state, so the same text shown twice in a row pops up again.
  useEffect(() => { if (error) { toast.error(error); onShown?.(); } }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (success) { toast.success(success); onShown?.(); } }, [success]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (info) { toast.info(info); onShown?.(); } }, [info]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
