import { BrowserRouter, Route, Routes } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ROUTES } from './constants/routes';
import { AccessView } from './views/AccessView';
import { AdminView } from './views/AdminView';
import { AgendaView } from './views/AgendaView';
import { ConversationView } from './views/ConversationView';
import { MaterialsView } from './views/MaterialsView';
import { NotFoundView } from './views/NotFoundView';
import { NotesView } from './views/NotesView';
import { ResourcesView } from './views/ResourcesView';
import { ScheduleView } from './views/ScheduleView';
import { WorkspaceLayout } from './views/WorkspaceLayout';

/** Route definitions shared between the browser app and router-based tests. */
export function AppRoutes() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route path={ROUTES.ACCESS} element={<AccessView />} />
        <Route element={<WorkspaceLayout />}>
          <Route path={ROUTES.CONVERSATION} element={<ConversationView />} />
          <Route path={ROUTES.NOTES} element={<NotesView />} />
          <Route path={ROUTES.MATERIALS} element={<MaterialsView />} />
          <Route path={ROUTES.RESOURCES} element={<ResourcesView />} />
          <Route path={ROUTES.SCHEDULE} element={<ScheduleView />} />
          <Route path={ROUTES.AGENDA} element={<AgendaView />} />
          <Route path={ROUTES.ADMIN} element={<AdminView />} />
        </Route>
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
