import { useEffect, useState } from 'react';
import { getCurrentSession } from '../api/chat-api-client';
import type { SessionSummary } from '../api/chat-api.types';

/** Loads the active student's session profile when enabled and an authenticated cookie exists. */
export function useSession(enabled = true): SessionSummary | null {
  const [session, setSession] = useState<SessionSummary | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let active = true;

    void getCurrentSession()
      .then((summary) => {
        if (active && typeof summary?.email === 'string' && summary.email.length > 0) {
          setSession(summary);
        }
      })
      .catch(() => {
        // Unauthenticated views or local mocks without /auth/session stay gracefully empty.
      });

    return () => {
      active = false;
    };
  }, [enabled]);

  return session;
}
