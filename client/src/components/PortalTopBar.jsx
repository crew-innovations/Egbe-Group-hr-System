import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { ThemeToggle } from '../theme';
import { Icon } from '../icons';
import { NotificationsBell } from '../screens/NotificationsBell';

/**
 * Shared top bar for Office, Client, and Worker portals.
 * title — portal brand label (e.g. EGBE Office)
 * showMenu — hamburger that opens the side drawer (office/client mobile)
 */
export function PortalTopBar({
  title,
  showMenu = false,
  menuOpen = false,
  onOpenMenu,
}) {
  const { signOut } = useAuth();
  const { t } = useT();

  return (
    <header className="top portal-top">
      <div className="who who-with-nav">
        {showMenu ? (
          <button
            className="button button-quiet mobile-nav-btn portal-menu-btn"
            type="button"
            aria-label={t('nav.openMenu')}
            aria-expanded={menuOpen}
            onClick={onOpenMenu}
          >
            <Icon name="menu" />
          </button>
        ) : null}
        <div className="top-who-copy portal-top-title">
          <strong>{title}</strong>
        </div>
      </div>
      <div className="top-actions portal-top-actions">
        <LangToggle />
        <ThemeToggle />
        <NotificationsBell />
        <button
          className="button button-quiet portal-top-signout"
          type="button"
          onClick={signOut}
          title={t('nav.signOut')}
          aria-label={t('nav.signOut')}
        >
          <Icon name="signout" />
          <span className="portal-top-signout-label">{t('nav.signOut')}</span>
        </button>
      </div>
    </header>
  );
}
