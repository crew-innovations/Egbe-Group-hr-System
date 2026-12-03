import {
  createContext, useCallback, useContext, useMemo, useRef, useState,
} from 'react';

const ToastContext = createContext(null);

let idSeq = 0;

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setItems((prev) => prev.filter((row) => row.id !== id));
  }, []);

  const push = useCallback((tone, text) => {
    const message = String(text || '').trim();
    if (!message) return;
    const id = ++idSeq;
    setItems((prev) => [...prev.slice(-4), { id, tone, message }]);
    const timer = setTimeout(() => dismiss(id), tone === 'error' ? 6500 : 3800);
    timers.current.set(id, timer);
  }, [dismiss]);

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
            className={`toast-item toast-${item.tone}`}
            role={item.tone === 'error' ? 'alert' : 'status'}
          >
            <span>{item.message}</span>
            <button type="button" className="toast-close" onClick={() => dismiss(item.id)} aria-label="Dismiss">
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
