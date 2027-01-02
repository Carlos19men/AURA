import { useEffect, useState } from 'react';
import { getNotesImportOptions } from '../api/chat-api-client';
import type { AcademicOptionItem } from '../api/chat-api.types';

/**
 * Display names of academic subject and period identifiers, loaded only when needed.
 * Unknown identifiers (or a failed load) keep showing the identifier itself.
 */
export function useAcademicLabels(enabled: boolean): ReadonlyMap<string, string> {
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const { subjects, periods } = await getNotesImportOptions();
        const items: AcademicOptionItem[] = [...subjects, ...periods];
        if (active) {
          setLabels(new Map(items.map((item) => [item.id, item.label])));
        }
      } catch {
        // Citations stay readable with their identifiers.
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [enabled]);

  return labels;
}
