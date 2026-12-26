import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { ACCESS_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Initial access view with disabled institutional login and demo conversation link. */
export function AccessView() {
  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{ACCESS_COPY.TITLE}</h1>
        <p className="body-text">{ACCESS_COPY.DESCRIPTION}</p>
        <div className="actions">
          <button
            type="button"
            className="button button-secondary"
            disabled
            aria-describedby="login-unavailable-note"
          >
            {ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON}
          </button>
          <Link className="button button-primary" to={ROUTES.CONVERSATION}>
            {ACCESS_COPY.DEMO_LINK}
          </Link>
        </div>
        <p id="login-unavailable-note" className="helper-text">
          {ACCESS_COPY.LOGIN_UNAVAILABLE}
        </p>
      </section>
    </PageLayout>
  );
}
