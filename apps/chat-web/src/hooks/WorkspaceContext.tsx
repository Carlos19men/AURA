import { createContext, useContext } from 'react';
import type { NotesImportPurpose, SessionSummary, StoredDocument } from '../api/chat-api.types';
import type { LoadStatus, useConversation } from '../hooks/useConversation';

export interface WorkspaceContextValue {
  conversation: ReturnType<typeof useConversation>;
  session: SessionSummary | null;
  draft: string;
  setDraft: (next: string) => void;
  sendDraft: (content: string) => Promise<boolean>;
  consultDraft: string;
  setConsultDraft: (next: string) => void;
  importDocumentId: string;
  setImportDocumentId: (next: string) => void;
  importDocumentName: string;
  setImportDocumentName: (next: string) => void;
  importSubjectId: string;
  setImportSubjectId: (next: string) => void;
  importPeriodId: string;
  setImportPeriodId: (next: string) => void;
  importPurpose: NotesImportPurpose;
  setImportPurpose: (next: NotesImportPurpose) => void;
  uploadSessionExpired: boolean;
  effectiveSessionExpired: boolean;
  isReady: boolean;
  /** True while a section may show its content, even if the chat history is still loading. */
  isContentVisible: boolean;
  isUploadBlocked: boolean;
  loadStatus: LoadStatus;
  handleSessionRevalidate: () => void;
  handleUploadSessionExpired: () => void;
  handleDocumentUploaded: (storedDocument: StoredDocument) => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** Reads shared workspace state provided by {@link WorkspaceLayout}. */
export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within WorkspaceLayout.');
  }
  return ctx;
}
