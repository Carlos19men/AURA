import { AcademicResourcesPanel } from '../components/AcademicResourcesPanel';
import { WorkspaceView } from '../components/WorkspaceView';
import { RESOURCES_PAGE_COPY } from '../constants/copy';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for consulting guidance-only institutional academic resources. */
export function ResourcesView() {
  const { isContentVisible, isUploadBlocked, handleUploadSessionExpired } = useWorkspace();

  return (
    <WorkspaceView title={RESOURCES_PAGE_COPY.TITLE} subtitle={RESOURCES_PAGE_COPY.SUBTITLE}>
      {isContentVisible ? (
        <AcademicResourcesPanel
          onSessionExpired={handleUploadSessionExpired}
          isBlocked={isUploadBlocked}
        />
      ) : null}
    </WorkspaceView>
  );
}
