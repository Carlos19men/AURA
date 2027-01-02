import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { logout } from '../api/chat-api-client';
import { APP_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { useSession } from '../hooks/useSession';
import { getAccountInitials, getAccountName } from '../utils/account';

/** Props for {@link PageLayout}. */
export interface PageLayoutProps {
  children: ReactNode;
  workspace?: boolean;
  loadSession?: boolean;
  headerAction?: ReactNode;
}

const MAIN_CONTENT_ID = 'main-content';

/** Shared shell rendered by every view with a skip link, header profile, and main landmark. */
export function PageLayout({
  children,
  workspace = false,
  loadSession = true,
  headerAction,
}: PageLayoutProps) {
  const session = useSession(loadSession);
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const profileName = session ? getAccountName(session.displayName, session.email) : null;

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      setSignedOut(true);
      void navigate(ROUTES.ACCESS, { replace: true });
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className={workspace ? 'workspace-page' : undefined}>
      <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>
        {APP_COPY.SKIP_TO_MAIN}
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-brand-group">
            {headerAction}
            <Link className="app-brand" to={ROUTES.ACCESS}>
              <img
                className="brand-mark"
                src={APP_COPY.BRAND_MARK_PATH}
                alt={APP_COPY.BRAND_NAME}
              />
            </Link>
          </div>

          {session && profileName && !signedOut ? (
            <details
              className="header-profile-dropdown"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  event.currentTarget.open = false;
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary className="header-profile" aria-label={APP_COPY.PROFILE_REGION_LABEL}>
                <span className="avatar" aria-hidden="true">
                  {getAccountInitials(profileName)}
                </span>
                <span className="account-text">
                  <span className="account-name">{profileName}</span>
                  <span className="account-email">{session.email}</span>
                </span>
              </summary>
              <div className="header-profile-actions">
                <span className="account-text">
                  <span className="account-name">{profileName}</span>
                  <span className="account-email">{session.email}</span>
                </span>
                <button
                  type="button"
                  className="sidebar-link"
                  disabled={loggingOut}
                  onClick={() => void handleLogout()}
                >
                  {loggingOut ? APP_COPY.LOGOUT_BUSY : APP_COPY.LOGOUT_BUTTON}
                </button>
                {logoutError ? <p role="alert">{APP_COPY.LOGOUT_ERROR}</p> : null}
              </div>
            </details>
          ) : null}
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} className={workspace ? 'app-main app-main-workspace' : 'app-main'}>
        {children}
      </main>
    </div>
  );
}
