import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { APP_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Props for {@link PageLayout}. */
export interface PageLayoutProps {
  children: ReactNode;
}

const MAIN_CONTENT_ID = 'main-content';

/** Shared shell rendered by every view with a skip link, header, and main landmark. */
export function PageLayout({ children }: PageLayoutProps) {
  return (
    <>
      <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>
        {APP_COPY.SKIP_TO_MAIN}
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <Link className="app-brand" to={ROUTES.ACCESS}>
            {APP_COPY.BRAND_NAME}
          </Link>
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} className="app-main">
        {children}
      </main>
    </>
  );
}
