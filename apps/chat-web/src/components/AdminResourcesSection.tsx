import { useCallback, useEffect, useState } from 'react';
import { queryAcademicResources } from '../api/chat-api-client';
import type { ResourceItem } from '../api/chat-api.types';
import { RESOURCE_KIND_LABELS } from '../constants/academic-labels';
import { ADMIN_FORM_COPY } from '../constants/copy';
import { AdminResourceForm } from './AdminResourceForm';
import { ErrorState } from './ErrorState';
import { Icon } from './Icon';
import { SkeletonRows } from './Skeleton';

const PAGE_SIZE = 100;

async function loadAllResources(): Promise<ResourceItem[]> {
  const items: ResourceItem[] = [];
  let cursor: string | null = null;
  do {
    const response = await queryAcademicResources({
      limit: PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
    });
    items.push(...response.data.items);
    cursor = response.data.page.nextCursor;
  } while (cursor);
  return items;
}

/** Campus resources an administrator can create and edit. */
export function AdminResourcesSection() {
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ResourceItem | 'new' | null>(null);

  const loadResources = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      setItems(await loadAllResources());
    } catch {
      setError(ADMIN_FORM_COPY.LOAD_ERROR);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadResources();
  }, [loadResources]);

  if (editing) {
    return (
      <section className="section">
        <button
          type="button"
          className="button button-text button-back"
          onClick={() => setEditing(null)}
        >
          <Icon name="previous" />
          {ADMIN_FORM_COPY.BACK_BUTTON}
        </button>
        <h2 className="section-title">
          {editing === 'new' ? ADMIN_FORM_COPY.NEW_RESOURCE : ADMIN_FORM_COPY.EDIT_RESOURCE}
        </h2>
        <AdminResourceForm
          resource={editing === 'new' ? undefined : editing}
          onSaved={() => {
            setEditing(null);
            void loadResources();
          }}
        />
      </section>
    );
  }

  return (
    <section className="section">
      <button
        type="button"
        className="button button-secondary"
        disabled={isLoading}
        onClick={() => setEditing('new')}
      >
        <Icon name="plus" />
        {ADMIN_FORM_COPY.NEW_RESOURCE}
      </button>
      {isLoading ? <SkeletonRows label={ADMIN_FORM_COPY.LOADING} count={4} /> : null}
      {error ? <ErrorState message={error} onRetry={() => void loadResources()} /> : null}
      {!isLoading && !error && items.length === 0 ? (
        <p className="helper-text">{ADMIN_FORM_COPY.EMPTY}</p>
      ) : null}
      {!isLoading && items.length > 0 ? (
        <ul className="item-list">
          {items.map((item) => (
            <li key={item.resourceId} className="item item-row">
              <div className="item-text">
                <span className="item-title">{item.name}</span>
                <span className="helper-text">
                  {[RESOURCE_KIND_LABELS[item.kind], item.campus, item.location].join(', ')}
                </span>
              </div>
              <button
                type="button"
                className="button button-text"
                aria-label={`${ADMIN_FORM_COPY.EDIT_BUTTON} ${item.name}`}
                onClick={() => setEditing(item)}
              >
                {ADMIN_FORM_COPY.EDIT_BUTTON}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
