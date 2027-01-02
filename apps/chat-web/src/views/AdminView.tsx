import { useEffect, useState } from 'react';
import { getNotesImportOptions } from '../api/chat-api-client';
import type { NotesImportOptionsResponse } from '../api/chat-api.types';
import { AdminAcademicDateForm, AdminEvaluationForm } from '../components/AdminAcademicForms';
import { AdminResourcesSection } from '../components/AdminResourcesSection';
import { LaboratoryAvailabilityUploadCard } from '../components/LaboratoryAvailabilityUploadCard';
import { TabPanel, Tabs, type TabOption } from '../components/Tabs';
import { WorkspaceView } from '../components/WorkspaceView';
import { ADMIN_PAGE_COPY } from '../constants/copy';
import { useWorkspace } from '../hooks/WorkspaceContext';
import { isAdmin } from '../utils/account';

type AdminTab = 'resources' | 'laboratories' | 'dates' | 'evaluations';

const ADMIN_TABS: readonly TabOption<AdminTab>[] = [
  { id: 'resources', label: ADMIN_PAGE_COPY.TAB_RESOURCES },
  { id: 'laboratories', label: ADMIN_PAGE_COPY.TAB_LABORATORIES },
  { id: 'dates', label: ADMIN_PAGE_COPY.TAB_DATES },
  { id: 'evaluations', label: ADMIN_PAGE_COPY.TAB_EVALUATIONS },
];

const NO_OPTIONS: NotesImportOptionsResponse = { periods: [], subjects: [] };

function AdminSections() {
  const [activeTab, setActiveTab] = useState<AdminTab>('resources');
  const [options, setOptions] = useState(NO_OPTIONS);

  useEffect(() => {
    // Without the catalog the period stays empty and the form cannot be sent.
    getNotesImportOptions().then(setOptions, () => undefined);
  }, []);

  return (
    <>
      <Tabs
        label={ADMIN_PAGE_COPY.TABS_LABEL}
        options={ADMIN_TABS}
        active={activeTab}
        onChange={setActiveTab}
      />
      <TabPanel id="resources" active={activeTab}>
        <AdminResourcesSection />
      </TabPanel>
      <TabPanel id="laboratories" active={activeTab}>
        <LaboratoryAvailabilityUploadCard />
      </TabPanel>
      <TabPanel id="dates" active={activeTab}>
        <AdminAcademicDateForm />
      </TabPanel>
      <TabPanel id="evaluations" active={activeTab}>
        <AdminEvaluationForm periods={options.periods} subjects={options.subjects} />
      </TabPanel>
    </>
  );
}

/** Maintenance of the institutional information, for administrators only. */
export function AdminView() {
  const { session, isContentVisible } = useWorkspace();
  const isForbidden = session !== null && !isAdmin(session);

  return (
    <WorkspaceView title={ADMIN_PAGE_COPY.TITLE} subtitle={ADMIN_PAGE_COPY.SUBTITLE}>
      {isContentVisible && isAdmin(session) ? <AdminSections /> : null}
      {isForbidden ? <p className="helper-text">{ADMIN_PAGE_COPY.FORBIDDEN}</p> : null}
    </WorkspaceView>
  );
}
