import { BrowserRouter, Route, Routes } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ROUTES } from './constants/routes';
import { AccessView } from './views/AccessView';
import { ConversationView } from './views/ConversationView';
import { NotFoundView } from './views/NotFoundView';

/** Route definitions shared between the browser app and router-based tests. */
export function AppRoutes() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route path={ROUTES.ACCESS} element={<AccessView />} />
        <Route path={ROUTES.CONVERSATION} element={<ConversationView />} />
        <Route path={ROUTES.NOT_FOUND} element={<NotFoundView />} />
      </Routes>
    </ErrorBoundary>
  );
}

/** Root application component wrapped in a browser router. */
export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
