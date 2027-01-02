/** Application route paths. */
export const ROUTES = {
  ACCESS: '/',
  CONVERSATION: '/conversation',
  NOTES: '/notes',
  MATERIALS: '/materials',
  RESOURCES: '/resources',
  SCHEDULE: '/schedule',
  AGENDA: '/agenda',
  ADMIN: '/admin',
  NOT_FOUND: '*',
} as const;

/** Search parameter that selects the open tab of the notes page. */
export const NOTES_TAB_PARAM = 'tab';

/** Tabs of the notes page. */
export const NotesTab = {
  ASK: 'ask',
  ADD: 'add',
  GUIDE: 'guide',
  SAVED: 'saved',
} as const;
export type NotesTab = (typeof NotesTab)[keyof typeof NotesTab];

/** Notes page opened on the tab that adds new notes. */
export const NOTES_ADD_ROUTE = `${ROUTES.NOTES}?${NOTES_TAB_PARAM}=${NotesTab.ADD}`;
