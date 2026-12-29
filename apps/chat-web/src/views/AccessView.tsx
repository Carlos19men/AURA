import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { buildGoogleLoginUrl } from '../config/app-config';
import { ACCESS_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Initial access view linking to institutional Google OAuth login and the user's conversation. */
export function AccessView() {
  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{ACCESS_COPY.TITLE}</h1>
        <p className="body-text">{ACCESS_COPY.DESCRIPTION}</p>
        <div className="actions">
          <a
            className="button button-primary"
            href={buildGoogleLoginUrl()}
            aria-describedby="login-help-note"
          >
            {ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON}
          </a>
          <Link className="button button-secondary" to={ROUTES.CONVERSATION}>
            {ACCESS_COPY.CONVERSATION_LINK}
          </Link>
        </div>
        <p id="login-help-note" className="helper-text">
          {ACCESS_COPY.LOGIN_HELP}
        </p>
      </section>
    </PageLayout>
  );
}
