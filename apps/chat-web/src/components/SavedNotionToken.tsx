import { NOTION_SAVED_COPY } from '../constants/copy';

/** Replaces the token field when the server already keeps the student's token. */
export function SavedNotionToken({ onForget }: { onForget: () => void }) {
  return (
    <p className="helper-text">
      {NOTION_SAVED_COPY.SAVED}{' '}
      <button type="button" className="button button-secondary" onClick={onForget}>
        {NOTION_SAVED_COPY.REPLACE}
      </button>
    </p>
  );
}
