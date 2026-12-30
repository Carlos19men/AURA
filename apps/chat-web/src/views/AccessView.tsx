import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { buildGoogleLoginUrl } from '../config/app-config';
import { ACCESS_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

const LOGIN_HELP_ID = 'login-help-note';
const UCAB_LOGO_PATH = '/ucab-logo.svg';

/** Initial access view linking to institutional Google OAuth login and the user's conversation. */
export function AccessView() {
  return (
    <PageLayout>
      <div className="access-stage">
        <section className="access-panel" aria-labelledby="access-heading">
          <img
            className="access-logo"
            src={UCAB_LOGO_PATH}
            alt={SIDEBAR_COPY.LOGO_ALT}
          />
          <h1 id="access-heading" className="access-title">
            {ACCESS_COPY.TITLE}
          </h1>
          <p className="access-description">{ACCESS_COPY.DESCRIPTION}</p>
          <div className="access-actions">
            <a
              className="button button-primary access-primary-button"
              href={buildGoogleLoginUrl()}
              aria-describedby={LOGIN_HELP_ID}
            >
              {ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON}
            </a>
            <Link className="access-secondary-link" to={ROUTES.CONVERSATION}>
              {ACCESS_COPY.CONVERSATION_LINK}
            </Link>
          </div>
          <p id={LOGIN_HELP_ID} className="access-helper-text">
            {ACCESS_COPY.LOGIN_HELP}
          </p>
        </section>
      </div>
    </PageLayout>
  );
}
