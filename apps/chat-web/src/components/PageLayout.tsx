import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { logout } from '../api/chat-api-client';
import { APP_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { useSession } from '../hooks/useSession';

/** Props for {@link PageLayout}. */
export interface PageLayoutProps {
  children: ReactNode;
  workspace?: boolean;
  loadSession?: boolean;
  headerAction?: ReactNode;
}

const MAIN_CONTENT_ID = 'main-content';

function getDisplayName(displayName: string | null, email: string): string {
  const trimmed = displayName?.trim();
  if (trimmed) {
    return trimmed;
  }
  const emailPrefix = email.split('@')[0]?.trim();
  return emailPrefix || APP_COPY.PROFILE_DEFAULT_NAME;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'UC';
}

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
  const profileName = session ? getDisplayName(session.displayName, session.email) : null;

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
              {APP_COPY.BRAND_NAME}
            </Link>
            <span className="app-brand-badge">{APP_COPY.BRAND_SUBTITLE}</span>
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
                <span className="header-profile-avatar" aria-hidden="true">
                  {getInitials(profileName)}
                </span>
                <span className="header-profile-info">
                  <span className="header-profile-name">{profileName}</span>
                  <span className="header-profile-email">{session.email}</span>
                </span>
              </summary>
              <div className="header-profile-actions">
                <button type="button" disabled={loggingOut} onClick={() => void handleLogout()}>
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
