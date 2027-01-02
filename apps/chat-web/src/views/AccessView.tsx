import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { buildGoogleLoginUrl } from '../config/app-config';
import { ACCESS_COPY, APP_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

const LOGIN_HELP_ID = 'login-help-note';
const UCAB_LOGO_PATH = '/ucab-logo.svg';

/** Initial access view linking to institutional Google OAuth login and the user's conversation. */
export function AccessView() {
  return (
    <PageLayout>
      <section className="centered-page access-page" aria-labelledby="access-heading">
        <h1 id="access-heading" className="access-title">
          {ACCESS_COPY.TITLE_GREETING}{' '}
          <span className="brand-logo">
            <img className="brand-mark" src={APP_COPY.BRAND_MARK_PATH} alt="" />
            {APP_COPY.BRAND_NAME}
          </span>
        </h1>
        <p className="view-subtitle">{ACCESS_COPY.DESCRIPTION}</p>
        <a
          className="button button-primary access-button"
          href={buildGoogleLoginUrl()}
          aria-describedby={LOGIN_HELP_ID}
        >
          {ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON}
        </a>
        <p id={LOGIN_HELP_ID} className="helper-text">
          {ACCESS_COPY.LOGIN_HELP}
        </p>
        <Link to={ROUTES.CONVERSATION}>{ACCESS_COPY.CONVERSATION_LINK}</Link>
        <img className="access-logo" src={UCAB_LOGO_PATH} alt={SIDEBAR_COPY.LOGO_ALT} />
      </section>
    </PageLayout>
  );
}
