import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { APP_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { useSession } from '../hooks/useSession';

/** Props for {@link PageLayout}. */
export interface PageLayoutProps {
  children: ReactNode;
  workspace?: boolean;
  loadSession?: boolean;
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
export function PageLayout({ children, workspace = false, loadSession = true }: PageLayoutProps) {
  const session = useSession(loadSession);
  const profileName = session ? getDisplayName(session.displayName, session.email) : null;

  return (
    <>
      <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>
        {APP_COPY.SKIP_TO_MAIN}
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-brand-group">
            <Link className="app-brand" to={ROUTES.ACCESS}>
              {APP_COPY.BRAND_NAME}
            </Link>
            <span className="app-brand-badge">{APP_COPY.BRAND_SUBTITLE}</span>
          </div>

          {session && profileName ? (
            <div className="header-profile" aria-label={APP_COPY.PROFILE_REGION_LABEL}>
              <span className="header-profile-avatar" aria-hidden="true">
                {getInitials(profileName)}
              </span>
              <div className="header-profile-info">
                <p className="header-profile-name">{profileName}</p>
                <p className="header-profile-email">{session.email}</p>
              </div>
            </div>
          ) : null}
        </div>
      </header>
      <main
        id={MAIN_CONTENT_ID}
        className={workspace ? 'app-main app-main-workspace' : 'app-main'}
      >
        {children}
      </main>
    </>
  );
}
