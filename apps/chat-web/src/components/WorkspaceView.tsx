import type { ReactNode } from 'react';
import { CONVERSATION_COPY } from '../constants/copy';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';
import { ErrorState } from './ErrorState';
import { SessionExpiredState } from './SessionExpiredState';

/** Props for {@link WorkspaceView}. */
export interface WorkspaceViewProps {
  title: string;
  subtitle: string;
  sessionExpiredMessage?: string;
  children: ReactNode;
}

/** Page frame shared by every section: heading plus session and error states. */
export function WorkspaceView({
  title,
  subtitle,
  sessionExpiredMessage = CONVERSATION_COPY.SESSION_EXPIRED,
  children,
}: WorkspaceViewProps) {
  const { conversation, effectiveSessionExpired, loadStatus, handleSessionRevalidate } =
    useWorkspace();
  const isLoading = loadStatus === LoadStatus.LOADING;

  return (
    <section className="workspace-view">
      <header className="view-header">
        <h1 className="view-title">{title}</h1>
        <p className="view-subtitle">{subtitle}</p>
      </header>

      {effectiveSessionExpired && !isLoading ? (
        <SessionExpiredState message={sessionExpiredMessage} onRetry={handleSessionRevalidate} />
      ) : null}

      {loadStatus === LoadStatus.ERROR && !effectiveSessionExpired ? (
        <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={conversation.retryLoad} />
      ) : null}

      {children}
    </section>
  );
}
