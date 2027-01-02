import { useCallback, useEffect, useState } from 'react';

const NOTION_CONNECTION_ENDPOINT = '/api/g1/notion/connection';

export interface NotionConnection {
  /** True when the server keeps an encrypted token for this student. */
  saved: boolean;
  refresh: () => Promise<void>;
  forget: () => Promise<void>;
}

/** Shared state of the stored Notion token for the notes screen. */
export function useNotionConnection(): NotionConnection {
  const [saved, setSaved] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = await fetch(NOTION_CONNECTION_ENDPOINT, { credentials: 'include' });
      const body = (await response.json()) as { saved?: boolean };
      setSaved(response.ok && body.saved === true);
    } catch {
      setSaved(false);
    }
  }, []);

  const forget = useCallback(async (): Promise<void> => {
    await fetch(NOTION_CONNECTION_ENDPOINT, { method: 'DELETE', credentials: 'include' });
    await refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { saved, refresh, forget };
}
