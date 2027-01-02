import { WeeklyAgendaPanel } from '../components/WeeklyAgendaPanel';
import { WorkspaceView } from '../components/WorkspaceView';
import { AGENDA_PAGE_COPY } from '../constants/copy';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for inspecting the student's confirmed weekly class agenda. */
export function AgendaView() {
  const { isContentVisible, handleUploadSessionExpired } = useWorkspace();

  return (
    <WorkspaceView title={AGENDA_PAGE_COPY.TITLE} subtitle={AGENDA_PAGE_COPY.SUBTITLE}>
      {isContentVisible ? (
        <WeeklyAgendaPanel onSessionExpired={handleUploadSessionExpired} />
      ) : null}
    </WorkspaceView>
  );
}
