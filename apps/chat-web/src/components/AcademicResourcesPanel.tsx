import { getResourceFreshness } from '../utils/resource-freshness';
import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  queryAcademicResources,
} from '../api/chat-api-client';
import {
  AcademicResourceKind,
  G1ErrorCode,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type {
  ResourceItem,
  ResourceQueryMeta,
  ResourceQueryResponse,
  ResourceWeeklyWindow,
} from '../api/chat-api.types';
import { CAMPUS_PANEL_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

type ResourceKindFilter = '' | AcademicResourceKind;

const KIND_OPTIONS: ReadonlyArray<{ value: ResourceKindFilter; label: string }> = [
  { value: '', label: CONVERSATION_COPY.RESOURCES_KIND_ALL },
  { value: AcademicResourceKind.LABORATORY, label: CONVERSATION_COPY.RESOURCES_KIND_LABORATORY },
  { value: AcademicResourceKind.LIBRARY, label: CONVERSATION_COPY.RESOURCES_KIND_LIBRARY },
  { value: AcademicResourceKind.STUDY_ROOM, label: CONVERSATION_COPY.RESOURCES_KIND_STUDY_ROOM },
];

const KIND_LABEL_BY_VALUE: Record<AcademicResourceKind, string> = {
  [AcademicResourceKind.LABORATORY]: CONVERSATION_COPY.RESOURCES_KIND_LABORATORY,
  [AcademicResourceKind.LIBRARY]: CONVERSATION_COPY.RESOURCES_KIND_LIBRARY,
  [AcademicResourceKind.STUDY_ROOM]: CONVERSATION_COPY.RESOURCES_KIND_STUDY_ROOM,
};

const WEEKDAY_LABEL_BY_ISO: Record<number, string> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

/** One line per weekday and time zone: a lab has several free slots a day. */
function formatWeeklyWindows(windows: ResourceWeeklyWindow[]): string[] {
  const slotsByDay = new Map<string, string[]>();
  for (const window of windows) {
    const dayLabel = WEEKDAY_LABEL_BY_ISO[window.dayOfWeek] ?? `Día ${window.dayOfWeek}`;
    const key = `${dayLabel}|${window.timeZone}`;
    const slots = slotsByDay.get(key) ?? [];
    slotsByDay.set(key, [...slots, `${window.startLocalTime}–${window.endLocalTime}`]);
  }
  return [...slotsByDay].map(([key, slots]) => {
    const [dayLabel, timeZone] = key.split('|');
    return `${dayLabel}: ${slots.join(', ')} (${timeZone})`;
  });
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
  const headingId = useId();
  const kindSelectId = useId();
  const campusInputId = useId();
  const capabilityInputId = useId();
  const resultsHeadingId = useId();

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

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitQuery();
  };

  const isDisabled = isLoading || isBlocked;
  const items: ResourceItem[] = response?.data.items ?? [];
  const metaWarnings = response?.meta.warnings ?? [];
  const metaMissingFields = response?.meta.missingFields ?? [];

  return (
    <section className="academic-resources-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="academic-resources-heading">
        {CONVERSATION_COPY.RESOURCES_SECTION_TITLE}
      </h2>
      <p className="helper-text academic-resources-description">
        {CONVERSATION_COPY.RESOURCES_SECTION_DESCRIPTION}
      </p>

      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {isLoading ? <LoadingState message={CONVERSATION_COPY.RESOURCES_LOADING} /> : null}

      <form className="academic-resources-form" onSubmit={handleSubmit} aria-busy={isLoading}>
        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={kindSelectId}>
            {CONVERSATION_COPY.RESOURCES_KIND_LABEL}
          </label>
          <select
            id={kindSelectId}
            className="document-upload-select"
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

        <div className="resources-filters-grid">
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={campusInputId}>
              {CONVERSATION_COPY.RESOURCES_CAMPUS_LABEL}
            </label>
            <input
              id={campusInputId}
              className="message-input"
              type="text"
              value={campus}
              onChange={handleCampusChange}
              placeholder={CONVERSATION_COPY.RESOURCES_CAMPUS_PLACEHOLDER}
              readOnly={isDisabled}
            />
          </div>

          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={capabilityInputId}>
              {CONVERSATION_COPY.RESOURCES_CAPABILITY_LABEL}
            </label>
            <input
              id={capabilityInputId}
              className="message-input"
              type="text"
              value={capability}
              onChange={handleCapabilityChange}
              placeholder={CONVERSATION_COPY.RESOURCES_CAPABILITY_PLACEHOLDER}
              readOnly={isDisabled}
            />
          </div>
        </div>

        <div>
          <button type="submit" className="button button-primary" disabled={isDisabled}>
            {isLoading
              ? CONVERSATION_COPY.RESOURCES_BUTTON_BUSY
              : CONVERSATION_COPY.RESOURCES_BUTTON}
          </button>
        </div>
      </form>

      {response && metaWarnings.length > 0 ? (
        <div className="resources-warnings" aria-live="polite">
          <p className="resources-warnings-heading">
            {CONVERSATION_COPY.RESOURCES_WARNINGS_HEADING}
          </p>
          {metaWarnings.map((warning, index) => (
            <p key={`${warning}-${index}`} className="resources-warning-item">
              {formatWarningText(warning)}
            </p>
          ))}
        </div>
      ) : null}

      {response ? (
        <div className="resources-results-container" aria-live="polite">
          <h3 id={resultsHeadingId} className="resources-results-heading">
            {CONVERSATION_COPY.RESOURCES_RESULTS_HEADING}
          </h3>

          <div className="resources-coverage">
            <dl className="document-upload-meta-list">
              <div className="document-upload-meta-row">
                <dt>{CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL}</dt>
                <dd>{formatCompleteness(response.meta.completeness)}</dd>
              </div>
              {metaMissingFields.length > 0 ? (
                <div className="document-upload-meta-row">
                  <dt>{CONVERSATION_COPY.RESOURCES_MISSING_FIELDS_LABEL}</dt>
                  <dd>{metaMissingFields.join(', ')}</dd>
                </div>
              ) : null}
            </dl>
          </div>

          {items.length === 0 ? (
            <p className="helper-text">{CONVERSATION_COPY.RESOURCES_EMPTY}</p>
          ) : (
            <ul className="resources-list" aria-labelledby={resultsHeadingId}>
              {items.map((item) => (
                <li key={item.resourceId} className="resource-card">
                  <div className="resource-card-header">
                    <span className="resource-card-name">{item.name}</span>
                    {getResourceFreshness(item.source).isExpired ? (
                      <span className="resource-flag">{CAMPUS_PANEL_COPY.WARNING_EXPIRED_REFERENCE}</span>
                    ) : getResourceFreshness(item.source).isStale ? (
                      <span className="resource-flag">{CAMPUS_PANEL_COPY.WARNING_STALE_REVIEW}</span>
                    ) : null}
                    <span className="resource-kind-badge">
                      {KIND_LABEL_BY_VALUE[item.kind] ?? item.kind}
                    </span>
                  </div>

                  <dl className="document-upload-meta-list">
                    <div className="document-upload-meta-row">
                      <dt>{CONVERSATION_COPY.RESOURCES_CAMPUS_FIELD}</dt>
                      <dd>{item.campus}</dd>
                    </div>
                    <div className="document-upload-meta-row">
                      <dt>{CONVERSATION_COPY.RESOURCES_LOCATION_FIELD}</dt>
                      <dd>{item.location}</dd>
                    </div>
                    {typeof item.capacity === 'number' ? (
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_CAPACITY_FIELD}</dt>
                        <dd>{item.capacity}</dd>
                      </div>
                    ) : null}
                    {item.capabilities.length > 0 ? (
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_CAPABILITIES_FIELD}</dt>
                        <dd>{item.capabilities.join(', ')}</dd>
                      </div>
                    ) : null}
                  </dl>

                  <div className="resource-subsection">
                    <p className="resource-subsection-title">
                      {CONVERSATION_COPY.RESOURCES_WINDOWS_FIELD}
                    </p>
                    {item.weeklyWindows.length === 0 ? (
                      <p className="resource-detail-text">
                        {CONVERSATION_COPY.RESOURCES_WINDOWS_EMPTY}
                      </p>
                    ) : (
                      formatWeeklyWindows(item.weeklyWindows).map((line) => (
                        <p key={`${item.resourceId}-${line}`} className="resource-detail-text">
                          {line}
                        </p>
                      ))
                    )}
                  </div>

                  {item.conditions.length > 0 ? (
                    <div className="resource-subsection">
                      <p className="resource-subsection-title">
                        {CONVERSATION_COPY.RESOURCES_CONDITIONS_FIELD}
                      </p>
                      {item.conditions.map((condition, index) => (
                        <p key={`${item.resourceId}-cond-${index}`} className="resource-detail-text">
                          {condition}
                        </p>
                      ))}
                    </div>
                  ) : null}

                  {item.knownExceptions.length > 0 ? (
                    <div className="resource-subsection">
                      <p className="resource-subsection-title">
                        {CONVERSATION_COPY.RESOURCES_EXCEPTIONS_FIELD}
                      </p>
                      {item.knownExceptions.map((exception, index) => (
                        <p key={`${item.resourceId}-exc-${index}`} className="resource-detail-text">
                          {exception.reason} ({exception.startAt} – {exception.endAt})
                        </p>
                      ))}
                    </div>
                  ) : null}

                  {item.requiresOnSiteConfirmation ? (
                    <p className="resource-confirmation-notice">
                      {CONVERSATION_COPY.RESOURCES_CONFIRMATION_NOTICE}
                    </p>
                  ) : null}

                  <div className="resource-source">
                    <p className="resource-subsection-title">
                      {CONVERSATION_COPY.RESOURCES_SOURCE_HEADING}
                    </p>
                    <dl className="document-upload-meta-list">
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_TITLE_FIELD}</dt>
                        <dd>{item.source.title}</dd>
                      </div>
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_VERSION_FIELD}</dt>
                        <dd>v{item.source.version}</dd>
                      </div>
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_VALIDITY_FIELD}</dt>
                        <dd>
                          {formatValidityRange(item.source.validFrom, item.source.validUntil)}
                        </dd>
                      </div>
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_FIELD}</dt>
                        <dd>{formatValidationScope(item.source.validationScope)}</dd>
                      </div>
                    </dl>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
