import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ChatApiError, ChatApiErrorKind, queryAcademicResources } from '../api/chat-api-client';
import { AcademicResourceKind, G1ErrorCode, ResourceValidationScope } from '../api/chat-api.types';
import type {
  ResourceItem,
  ResourceQueryMeta,
  ResourceQueryResponse,
  ResourceWeeklyWindow,
} from '../api/chat-api.types';
import { RESOURCE_KIND_LABELS, WEEKDAY_LABELS } from '../constants/academic-labels';
import { CONVERSATION_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { getResourceFreshness } from '../utils/resource-freshness';
import { ErrorState } from './ErrorState';
import { Bone, Skeleton } from './Skeleton';

type ResourceKindFilter = '' | AcademicResourceKind;

const KIND_OPTIONS: ReadonlyArray<{ value: ResourceKindFilter; label: string }> = [
  { value: '', label: CONVERSATION_COPY.RESOURCES_KIND_ALL },
  { value: AcademicResourceKind.LABORATORY, label: CONVERSATION_COPY.RESOURCES_KIND_LABORATORY },
  { value: AcademicResourceKind.LIBRARY, label: CONVERSATION_COPY.RESOURCES_KIND_LIBRARY },
  { value: AcademicResourceKind.STUDY_ROOM, label: CONVERSATION_COPY.RESOURCES_KIND_STUDY_ROOM },
];

const MISSING_FIELD_LABELS: Record<string, string> = {
  source: CONVERSATION_COPY.RESOURCES_MISSING_SOURCE,
  weeklyWindows: CONVERSATION_COPY.RESOURCES_MISSING_WINDOWS,
  capacity: CONVERSATION_COPY.RESOURCES_MISSING_CAPACITY,
};

/** One row per weekday: a lab has several free slots a day. */
function groupWeeklyWindows(
  windows: ResourceWeeklyWindow[],
): Array<{ day: string; slots: string }> {
  const slotsByDay = new Map<string, string[]>();
  for (const window of windows) {
    const dayLabel = WEEKDAY_LABELS[window.dayOfWeek] ?? `Día ${window.dayOfWeek}`;
    const slots = slotsByDay.get(dayLabel) ?? [];
    slotsByDay.set(dayLabel, [...slots, `${window.startLocalTime}–${window.endLocalTime}`]);
  }
  return [...slotsByDay].map(([day, slots]) => ({ day, slots: slots.join(', ') }));
}

function formatValidityRange(validFrom: string, validUntil: string | null): string {
  return validUntil
    ? `${validFrom} a ${validUntil}`
    : `${validFrom} (${CONVERSATION_COPY.RESOURCES_SOURCE_VALIDITY_OPEN})`;
}

function formatValidationScope(scope: ResourceValidationScope): string {
  return scope === ResourceValidationScope.INSTITUTIONAL_DOCUMENT
    ? CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_INSTITUTIONAL
    : CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_PROJECT;
}

function formatWarningText(warning: string): string {
  if (warning === 'UNVERIFIED_SOURCE') {
    return CONVERSATION_COPY.RESOURCES_WARNING_UNVERIFIED_SOURCE;
  }
  if (warning.startsWith('EXPIRED_REFERENCE:')) {
    return CONVERSATION_COPY.RESOURCES_WARNING_EXPIRED_REFERENCE;
  }
  if (warning.startsWith('STALE_REVIEW:')) {
    return CONVERSATION_COPY.RESOURCES_WARNING_STALE_REVIEW;
  }
  return warning;
}

function formatCompleteness(completeness: ResourceQueryMeta['completeness']): string {
  return completeness === 'complete'
    ? CONVERSATION_COPY.RESOURCES_COVERAGE_COMPLETE
    : CONVERSATION_COPY.RESOURCES_COVERAGE_PARTIAL;
}

const SKELETON_NAME_WIDTHS = [30, 22, 26];

function mapResourcesErrorMessage(error: unknown): string {
  if (!(error instanceof ChatApiError)) {
    return CONVERSATION_COPY.RESOURCES_ERROR_GENERIC;
  }

  if (
    error.status === 403 ||
    error.code === G1ErrorCode.G1_OPERATION_NOT_ALLOWED ||
    error.code === G1ErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER ||
    error.code === G1ErrorCode.DELEGATED_SCOPE_FORBIDDEN
  ) {
    return CONVERSATION_COPY.RESOURCES_ERROR_FORBIDDEN;
  }

  if (error.kind === ChatApiErrorKind.VALIDATION || error.code === G1ErrorCode.G1_INVALID_INPUT) {
    return CONVERSATION_COPY.RESOURCES_ERROR_VALIDATION;
  }

  if (error.status === 504 || error.code === G1ErrorCode.G1_UPSTREAM_TIMEOUT) {
    return CONVERSATION_COPY.RESOURCES_ERROR_TIMEOUT;
  }

  if (
    error.status === 502 ||
    error.status === 503 ||
    error.code === G1ErrorCode.G1_UPSTREAM_UNAVAILABLE ||
    error.code === G1ErrorCode.G1_INVALID_OUTPUT ||
    error.code === G1ErrorCode.G1_DESTINATION_NOT_CONFIGURED ||
    error.code === G1ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED ||
    error.code === G1ErrorCode.G1_OPERATION_NOT_ENABLED
  ) {
    return CONVERSATION_COPY.RESOURCES_ERROR_UNAVAILABLE;
  }

  return CONVERSATION_COPY.RESOURCES_ERROR_GENERIC;
}

function getFreshnessWarning(source: ResourceItem['source']): string | null {
  const { isExpired, isStale } = getResourceFreshness(source);
  if (isExpired) {
    return CONVERSATION_COPY.RESOURCES_FLAG_EXPIRED;
  }
  return isStale ? CONVERSATION_COPY.RESOURCES_FLAG_STALE : null;
}

function formatMissingFields(fields: readonly string[]): string {
  return fields.map((field) => MISSING_FIELD_LABELS[field] ?? field).join(', ');
}

function ResourceCard({ item }: { item: ResourceItem }) {
  const freshnessWarning = getFreshnessWarning(item.source);

  return (
    <li className="item">
      <div className="item-header">
        <div className="item-text">
          <strong className="item-title">{item.name}</strong>
          <span className="agenda-details">
            <span>{RESOURCE_KIND_LABELS[item.kind] ?? item.kind}</span>
            <span>{item.campus}</span>
            <span>{item.location}</span>
          </span>
        </div>
        {freshnessWarning ? <span className="badge badge-warning">{freshnessWarning}</span> : null}
      </div>

      {item.weeklyWindows.length === 0 ? (
        <p className="helper-text">{CONVERSATION_COPY.RESOURCES_WINDOWS_EMPTY}</p>
      ) : (
        <dl className="meta-list" aria-label={CONVERSATION_COPY.RESOURCES_WINDOWS_FIELD}>
          {groupWeeklyWindows(item.weeklyWindows).map(({ day, slots }) => (
            <Fragment key={day}>
              <dt>{day}</dt>
              <dd>{slots}</dd>
            </Fragment>
          ))}
        </dl>
      )}

      {item.requiresOnSiteConfirmation ? (
        <p className="helper-text">{CONVERSATION_COPY.RESOURCES_CONFIRMATION_NOTICE}</p>
      ) : null}

      <details className="disclosure">
        <summary>{CONVERSATION_COPY.RESOURCES_DETAILS}</summary>
        <dl className="meta-list">
          {typeof item.capacity === 'number' ? (
            <>
              <dt>{CONVERSATION_COPY.RESOURCES_CAPACITY_FIELD}</dt>
              <dd>{item.capacity}</dd>
            </>
          ) : null}
          {item.capabilities.length > 0 ? (
            <>
              <dt>{CONVERSATION_COPY.RESOURCES_CAPABILITIES_FIELD}</dt>
              <dd>{item.capabilities.join(', ').replaceAll('_', ' ')}</dd>
            </>
          ) : null}
          {item.conditions.length > 0 ? (
            <>
              <dt>{CONVERSATION_COPY.RESOURCES_CONDITIONS_FIELD}</dt>
              {item.conditions.map((condition) => (
                <dd key={condition}>{condition}</dd>
              ))}
            </>
          ) : null}
          {item.knownExceptions.length > 0 ? (
            <>
              <dt>{CONVERSATION_COPY.RESOURCES_EXCEPTIONS_FIELD}</dt>
              {item.knownExceptions.map((exception) => (
                <dd key={`${exception.reason}-${exception.startAt}`}>
                  {exception.reason} ({formatCaracasDateTime(exception.startAt)} –{' '}
                  {formatCaracasDateTime(exception.endAt)})
                </dd>
              ))}
            </>
          ) : null}
          <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_TITLE_FIELD}</dt>
          <dd>{item.source.title}</dd>
          <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_VERSION_FIELD}</dt>
          <dd>v{item.source.version}</dd>
          <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_VALIDITY_FIELD}</dt>
          <dd>{formatValidityRange(item.source.validFrom, item.source.validUntil)}</dd>
          <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_FIELD}</dt>
          <dd>{formatValidationScope(item.source.validationScope)}</dd>
        </dl>
      </details>
    </li>
  );
}

/** Props for {@link AcademicResourcesPanel}. */
export interface AcademicResourcesPanelProps {
  onSessionExpired: () => void;
  isBlocked?: boolean;
}

/**
 * Accessible guidance-only institutional resources panel backed by SyncAcademia via chat-api.
 * Renders plain text only (no external links, tokens, or raw HTML) and always displays the
 * mandatory on-site confirmation warning alongside traceable source metadata.
 */
export function AcademicResourcesPanel({
  onSessionExpired,
  isBlocked = false,
}: AcademicResourcesPanelProps) {
  const kindSelectId = useId();
  const campusInputId = useId();
  const capabilityInputId = useId();

  const [kind, setKind] = useState<ResourceKindFilter>('');
  const [campus, setCampus] = useState('');
  const [capability, setCapability] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [response, setResponse] = useState<ResourceQueryResponse | null>(null);

  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleKindChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    if (isLoading || isBlocked) {
      return;
    }
    setKind(event.target.value as ResourceKindFilter);
  };

  const handleCampusChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isLoading || isBlocked) {
      return;
    }
    setCampus(event.target.value);
  };

  const handleCapabilityChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isLoading || isBlocked) {
      return;
    }
    setCapability(event.target.value);
  };

  const submitQuery = async (): Promise<void> => {
    if (isLoading || isBlocked || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const result = await queryAcademicResources({
        ...(kind ? { kind } : {}),
        ...(campus.trim().length > 0 ? { campus: campus.trim() } : {}),
        ...(capability.trim().length > 0 ? { capability: capability.trim() } : {}),
      });
      if (!isMountedRef.current) {
        return;
      }
      setResponse(result);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }

      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        setResponse(null);
        setErrorMessage(null);
        onSessionExpired();
        return;
      }

      setResponse(null);
      setErrorMessage(mapResourcesErrorMessage(error));
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    void submitQuery();
    // Only the first visit loads on its own; later queries wait for the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitQuery();
  };

  const isDisabled = isLoading || isBlocked;
  const items: ResourceItem[] = response?.data.items ?? [];
  const metaWarnings = response?.meta.warnings ?? [];
  const metaMissingFields = response?.meta.missingFields ?? [];

  return (
    <section className="section" aria-label={CONVERSATION_COPY.RESOURCES_RESULTS_HEADING}>
      <form className="filter-row" onSubmit={handleSubmit} aria-busy={isLoading}>
        <div className="field">
          <label className="field-label" htmlFor={kindSelectId}>
            {CONVERSATION_COPY.RESOURCES_KIND_LABEL}
          </label>
          <select
            id={kindSelectId}
            className="input"
            value={kind}
            onChange={handleKindChange}
            disabled={isDisabled}
          >
            {KIND_OPTIONS.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field-label" htmlFor={campusInputId}>
            {CONVERSATION_COPY.RESOURCES_CAMPUS_LABEL}
          </label>
          <input
            id={campusInputId}
            className="input"
            type="text"
            value={campus}
            onChange={handleCampusChange}
            placeholder={CONVERSATION_COPY.RESOURCES_CAMPUS_PLACEHOLDER}
            readOnly={isDisabled}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor={capabilityInputId}>
            {CONVERSATION_COPY.RESOURCES_CAPABILITY_LABEL}
          </label>
          <input
            id={capabilityInputId}
            className="input"
            type="text"
            value={capability}
            onChange={handleCapabilityChange}
            placeholder={CONVERSATION_COPY.RESOURCES_CAPABILITY_PLACEHOLDER}
            readOnly={isDisabled}
          />
        </div>

        <button type="submit" className="button button-primary" disabled={isDisabled}>
          {isLoading ? CONVERSATION_COPY.RESOURCES_BUTTON_BUSY : CONVERSATION_COPY.RESOURCES_BUTTON}
        </button>
      </form>

      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {isLoading ? (
        <Skeleton label={CONVERSATION_COPY.RESOURCES_LOADING}>
          <ul className="item-list">
            {SKELETON_NAME_WIDTHS.map((width) => (
              <li key={width} className="item">
                <div className="item-text">
                  <span className="item-title">
                    <Bone width={width} />
                  </span>
                  <span className="agenda-details">
                    <Bone width={10} />
                    <Bone width={8} />
                    <Bone width={14} />
                  </span>
                </div>
                <span className="helper-text">
                  <Bone width={34} />
                </span>
                <span className="helper-text">
                  <Bone width={18} />
                </span>
              </li>
            ))}
          </ul>
        </Skeleton>
      ) : null}

      {response && !isLoading ? (
        <div className="result" aria-live="polite">
          {metaWarnings.length > 0 ? (
            <div className="notice">
              <strong>{CONVERSATION_COPY.RESOURCES_WARNINGS_HEADING}</strong>
              {metaWarnings.map((warning) => (
                <p key={warning}>{formatWarningText(warning)}</p>
              ))}
            </div>
          ) : null}

          {items.length === 0 ? (
            <p className="helper-text">{CONVERSATION_COPY.RESOURCES_EMPTY}</p>
          ) : (
            <ul className="item-list" aria-label={CONVERSATION_COPY.RESOURCES_RESULTS_HEADING}>
              {items.map((item) => (
                <ResourceCard key={item.resourceId} item={item} />
              ))}
            </ul>
          )}

          <dl className="meta-list">
            <dt>{CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL}</dt>
            <dd>{formatCompleteness(response.meta.completeness)}</dd>
            {metaMissingFields.length > 0 ? (
              <>
                <dt>{CONVERSATION_COPY.RESOURCES_MISSING_FIELDS_LABEL}</dt>
                <dd>{formatMissingFields(metaMissingFields)}</dd>
              </>
            ) : null}
          </dl>
        </div>
      ) : null}
    </section>
  );
}
