import { useEffect } from 'react';
import { useT } from '../i18n';
import { Icon } from '../icons';

/** Right-side premium detail surface — replaces expand-below accordions. */
export function PremiumDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
}) {
  const { t } = useT();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('premium-drawer-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('premium-drawer-open');
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="premium-drawer-root" role="presentation">
      <button className="premium-drawer-backdrop" type="button" aria-label={t('Close')} onClick={onClose} />
      <aside
        className={`premium-drawer${wide ? ' premium-drawer-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || t('Details')}
      >
        <header className="premium-drawer-head">
          <div className="premium-drawer-titles">
            {subtitle ? <p className="eyebrow">{subtitle}</p> : null}
            <h2>{title}</h2>
          </div>
          <button className="button button-quiet premium-drawer-close" type="button" onClick={onClose} aria-label={t('Close')}>
            <Icon name="close" />
          </button>
        </header>
        <div className="premium-drawer-body">
          {children}
        </div>
        {footer ? <footer className="premium-drawer-foot">{footer}</footer> : null}
      </aside>
    </div>
  );
}
