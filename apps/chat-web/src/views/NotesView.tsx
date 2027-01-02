import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChatApiError, ChatApiErrorKind, getNotesImportOptions } from '../api/chat-api-client';
import { NotesImportStatus } from '../api/chat-api.types';
import type { AcademicOptionItem, SubjectOptionItem } from '../api/chat-api.types';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageList } from '../components/MessageList';
import { NotesAudioRecordingSection } from '../components/NotesAudioRecordingSection';
import { NotesConsultationForm } from '../components/NotesConsultationForm';
import { NotesImportPanel } from '../components/NotesImportPanel';
import { NotesLinkImportForm } from '../components/NotesLinkImportForm';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SavedNotesSection } from '../components/SavedNotesSection';
import { StudyGuideSection } from '../components/StudyGuideSection';
import { TabPanel, Tabs, type TabOption } from '../components/Tabs';
import { WorkspaceView } from '../components/WorkspaceView';
import { CONVERSATION_COPY, NOTES_PAGE_COPY } from '../constants/copy';
import { NOTES_TAB_PARAM, NotesTab } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useNotionConnection } from '../hooks/useNotionConnection';
import { useWorkspace } from '../hooks/WorkspaceContext';

type NotesSource = 'file' | 'link' | 'audio';

const NOTES_TABS: readonly TabOption<NotesTab>[] = [
  { id: NotesTab.ASK, label: NOTES_PAGE_COPY.TAB_ASK },
  { id: NotesTab.ADD, label: NOTES_PAGE_COPY.TAB_ADD },
  { id: NotesTab.GUIDE, label: NOTES_PAGE_COPY.TAB_GUIDE },
  { id: NotesTab.SAVED, label: NOTES_PAGE_COPY.TAB_SAVED },
];

const SOURCE_TABS: readonly TabOption<NotesSource>[] = [
  { id: 'file', label: NOTES_PAGE_COPY.SOURCE_FILE, icon: 'notes' },
  { id: 'link', label: NOTES_PAGE_COPY.SOURCE_LINK, icon: 'link' },
  { id: 'audio', label: NOTES_PAGE_COPY.SOURCE_AUDIO, icon: 'microphone' },
];

/** Dedicated view for uploading, importing, and consulting private study notes with citations. */
export function NotesView() {
  const {
    conversation,
    consultDraft,
    setConsultDraft,
    importDocumentId,
    setImportDocumentId,
    importDocumentName,
    setImportDocumentName,
    importSubjectId,
    setImportSubjectId,
    importPeriodId,
    setImportPeriodId,
    importPurpose,
    setImportPurpose,
    effectiveSessionExpired,
    isContentVisible,
    isUploadBlocked,
    loadStatus,
    handleUploadSessionExpired,
    handleDocumentUploaded,
  } = useWorkspace();

  const notion = useNotionConnection();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get(NOTES_TAB_PARAM);
  const activeTab = NOTES_TABS.find((option) => option.id === requestedTab)?.id ?? NotesTab.ASK;
  const [source, setSource] = useState<NotesSource>('file');
  const [subjects, setSubjects] = useState<SubjectOptionItem[]>([]);
  const [periods, setPeriods] = useState<AcademicOptionItem[]>([]);
  const [isLoadingOptions, setIsLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const loadImportOptions = useCallback(async (): Promise<void> => {
    setIsLoadingOptions(true);
    setOptionsError(null);
    try {
      const response = await getNotesImportOptions();
      setSubjects(response.subjects);
      setPeriods(response.periods);
    } catch (error) {
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        handleUploadSessionExpired();
        return;
      }
      setOptionsError(CONVERSATION_COPY.IMPORT_OPTIONS_ERROR);
    } finally {
      setIsLoadingOptions(false);
    }
  }, [handleUploadSessionExpired]);

  useEffect(() => {
    if (!isContentVisible) {
      return;
    }
    void loadImportOptions();
  }, [isContentVisible, loadImportOptions]);

  // Each finished import adds a note the study guide can use.
  const completedImports = conversation.imports.filter(
    (item) => item.status === NotesImportStatus.SUCCEEDED,
  ).length;

  const [retiredCount, setRetiredCount] = useState(0);
  const handleRetired = (materialId: string): void => {
    conversation.forgetMaterial(materialId);
    setRetiredCount((count) => count + 1);
  };

  const isHistoryLoading = loadStatus === LoadStatus.LOADING;
  const isSessionExpiredWithConsultDraft =
    effectiveSessionExpired && !isHistoryLoading && consultDraft.length > 0;
  const showConsultationForm = isContentVisible || isSessionExpiredWithConsultDraft;
  const isConsultationBlocked = isHistoryLoading || isUploadBlocked || conversation.isSending;

  const selectForImport = (document: { documentId: string; fileName: string }): void => {
    setImportDocumentId(document.documentId);
    setImportDocumentName(document.fileName);
  };

  return (
    <WorkspaceView
      title={NOTES_PAGE_COPY.TITLE}
      subtitle={NOTES_PAGE_COPY.SUBTITLE}
      sessionExpiredMessage={
        isSessionExpiredWithConsultDraft ? CONVERSATION_COPY.SESSION_EXPIRED_SEND : undefined
      }
    >
      {showConsultationForm ? (
        <>
          <Tabs
            label={NOTES_PAGE_COPY.TABS_LABEL}
            options={NOTES_TABS}
            active={activeTab}
            onChange={(tab) => setSearchParams({ [NOTES_TAB_PARAM]: tab }, { replace: true })}
          />

          <TabPanel id={NotesTab.ASK} active={activeTab}>
            <NotesConsultationForm
              question={consultDraft}
              onQuestionChange={setConsultDraft}
              onSubmit={conversation.consultNotes}
              isConsulting={conversation.isConsulting}
              isBlocked={isConsultationBlocked}
            />
            {isContentVisible && conversation.isConsulting ? (
              <LoadingState message={CONVERSATION_COPY.CONSULTING} />
            ) : null}
            {isContentVisible && conversation.consultError ? (
              <ErrorState message={conversation.consultError} />
            ) : null}
            {isContentVisible ? (
              <section aria-label={CONVERSATION_COPY.CONSULT_RESULT_LABEL} aria-live="polite">
                {conversation.lastConsultation ? (
                  <MessageList
                    messages={[
                      conversation.lastConsultation.userMessage,
                      conversation.lastConsultation.assistantMessage,
                    ]}
                  />
                ) : null}
              </section>
            ) : null}
          </TabPanel>

          <TabPanel id={NotesTab.ADD} active={activeTab}>
            {isContentVisible ? (
              <>
                <Tabs
                  label={NOTES_PAGE_COPY.SOURCES_LABEL}
                  options={SOURCE_TABS}
                  active={source}
                  onChange={setSource}
                  variant="choice"
                />
                <TabPanel id="file" active={source}>
                  <PrivateDocumentUpload
                    onSessionExpired={handleUploadSessionExpired}
                    onUploaded={handleDocumentUploaded}
                    isBlocked={isUploadBlocked}
                  />
                </TabPanel>
                <TabPanel id="link" active={source}>
                  <NotesLinkImportForm
                    notion={notion}
                    onRegistered={selectForImport}
                    isBlocked={isUploadBlocked}
                  />
                </TabPanel>
                <TabPanel id="audio" active={source}>
                  <NotesAudioRecordingSection
                    onRegistered={selectForImport}
                    isBlocked={isUploadBlocked}
                  />
                </TabPanel>
                <NotesImportPanel
                  documentId={importDocumentId}
                  documentName={importDocumentName}
                  onDocumentIdChange={setImportDocumentId}
                  onDocumentNameChange={setImportDocumentName}
                  subjectId={importSubjectId}
                  onSubjectIdChange={setImportSubjectId}
                  periodId={importPeriodId}
                  onPeriodIdChange={setImportPeriodId}
                  subjects={subjects}
                  periods={periods}
                  isLoadingOptions={isLoadingOptions}
                  optionsError={optionsError}
                  onRetryOptions={() => {
                    void loadImportOptions();
                  }}
                  purpose={importPurpose}
                  onPurposeChange={setImportPurpose}
                  imports={conversation.imports}
                  isCreatingImport={conversation.isCreatingImport}
                  refreshingImportId={conversation.refreshingImportId}
                  importError={conversation.importError}
                  isBlocked={isUploadBlocked || isHistoryLoading}
                  isLoadingImports={isHistoryLoading}
                  onCreateImport={conversation.createImport}
                  onRefreshImport={conversation.refreshImport}
                />
              </>
            ) : null}
          </TabPanel>

          <TabPanel id={NotesTab.GUIDE} active={activeTab}>
            <StudyGuideSection refreshKey={completedImports + retiredCount} notion={notion} />
          </TabPanel>

          <TabPanel id={NotesTab.SAVED} active={activeTab}>
            <SavedNotesSection refreshKey={completedImports} onRetired={handleRetired} />
          </TabPanel>
        </>
      ) : null}
    </WorkspaceView>
  );
}
