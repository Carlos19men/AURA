import { ScheduleImportPanel } from '../components/ScheduleImportPanel';
import { WorkspaceView } from '../components/WorkspaceView';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view to upload, review, edit, recover, and confirm the student's schedule. */
export function ScheduleView() {
  const {
    isContentVisible,
    importDocumentId,
    importDocumentName,
    handleUploadSessionExpired,
  } = useWorkspace();

  return (
    <WorkspaceView
      title="Importar horario"
      subtitle="Sube tu PDF, revisa los datos extraídos, corrige los campos dudosos y confirma tu horario."
    >
      {isContentVisible ? (
        <ScheduleImportPanel
          initialDocumentId={importDocumentId}
          initialDocumentName={importDocumentName}
          onSessionExpired={handleUploadSessionExpired}
        />
      ) : null}
    </WorkspaceView>
  );
}
