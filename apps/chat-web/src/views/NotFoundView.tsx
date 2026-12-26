import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { NOT_FOUND_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Fallback view shown when the user navigates to an unknown route. */
export function NotFoundView() {
  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{NOT_FOUND_COPY.TITLE}</h1>
        <p className="body-text">{NOT_FOUND_COPY.DESCRIPTION}</p>
        <div className="actions">
          <Link className="button button-primary" to={ROUTES.ACCESS}>
            {NOT_FOUND_COPY.BACK_HOME}
          </Link>
        </div>
      </section>
    </PageLayout>
  );
}
