import { Link } from 'react-router';
import { PageLayout } from '../components/PageLayout';
import { NOT_FOUND_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Fallback view shown when the user navigates to an unknown route. */
export function NotFoundView() {
  return (
    <PageLayout>
      <section className="centered-page">
        <h1 className="view-title">{NOT_FOUND_COPY.TITLE}</h1>
        <p className="view-subtitle">{NOT_FOUND_COPY.DESCRIPTION}</p>
        <Link className="button button-primary" to={ROUTES.ACCESS}>
          {NOT_FOUND_COPY.BACK_HOME}
        </Link>
      </section>
    </PageLayout>
  );
}
