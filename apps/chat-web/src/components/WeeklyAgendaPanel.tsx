import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  getNotesImportOptions,
  queryAgenda,
} from '../api/chat-api-client';
import { ClassModality } from '../api/chat-api.types';
import type {
  AcademicOptionItem,
  AgendaAcademicDate,
  AgendaClassOccurrence,
  AgendaEvaluationItem,
  AgendaFreeWindow,
} from '../api/chat-api.types';
import { AGENDA_PAGE_COPY } from '../constants/copy';
import {
  formatCaracasTime,
  formatFreeWindows,
  getCaracasWeekRange,
  groupClassesByCaracasDay,
  hasNoConfirmedSchedule,
} from '../utils/agenda-week';
import { CanvasConnectionCard } from './CanvasConnectionCard';
import { EvaluationPlanCard } from './EvaluationPlanCard';
import { GoogleCalendarConnectionCard } from './GoogleCalendarConnectionCard';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

interface WeeklyAgendaPanelProps {
  onSessionExpired: () => void;
}

type AgendaStatus =
  | 'loading'
  | 'ready'
  | 'empty_week'
  | 'no_confirmed_schedule'
  | 'no_periods'
  | 'error';

const MODALITY_LABELS: Record<ClassModality, string> = {
  [ClassModality.IN_PERSON]: AGENDA_PAGE_COPY.MODALITY_IN_PERSON,
  [ClassModality.ONLINE]: AGENDA_PAGE_COPY.MODALITY_ONLINE,
  [ClassModality.HYBRID]: AGENDA_PAGE_COPY.MODALITY_HYBRID,
  [ClassModality.UNKNOWN]: AGENDA_PAGE_COPY.MODALITY_UNKNOWN,
};

function mapAgendaErrorMessage(error: unknown): string {
  if (error instanceof ChatApiError) {
    if (error.status === 403) {
      return AGENDA_PAGE_COPY.ERROR_FORBIDDEN;
    }
    if (error.status === 503) {
      return AGENDA_PAGE_COPY.ERROR_UNAVAILABLE;
    }
  }
  return AGENDA_PAGE_COPY.ERROR_GENERIC;
}

function ClassItemCard({ item }: { item: AgendaClassOccurrence }) {
  const start = formatCaracasTime(item.startAt);
  const end = formatCaracasTime(item.endAt);
  const modalityLabel = MODALITY_LABELS[item.modality];

  return (
    <li className="agenda-class-card">
      <div className="agenda-class-time">
        <span>{`${start} – ${end}`}</span>
        <span className="agenda-class-modality">{modalityLabel}</span>
      </div>
      <div className="agenda-class-body">
        <strong className="agenda-class-title">{item.title}</strong>
        <div className="agenda-class-meta">
          {item.room ? <span>{`${AGENDA_PAGE_COPY.ROOM_LABEL}: ${item.room}`}</span> : null}
          {item.teacher ? (
            <span>{`${AGENDA_PAGE_COPY.TEACHER_LABEL}: ${item.teacher}`}</span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function EvaluationItemCard({ item }: { item: AgendaEvaluationItem }) {
  const dueTime = item.dueAt ? formatCaracasTime(item.dueAt) : null;
  const title = item.title?.trim() || AGENDA_PAGE_COPY.ASSIGNMENT_FALLBACK_TITLE;
  const pointsLabel =
    typeof item.pointsPossible === 'number'
      ? `${item.pointsPossible} ${AGENDA_PAGE_COPY.ASSIGNMENT_POINTS_SUFFIX}`
      : null;

  return (
    <li className="agenda-class-card agenda-assignment-card">
      <div className="agenda-class-time">
        {dueTime ? <span>{`${AGENDA_PAGE_COPY.ASSIGNMENT_DUE_PREFIX} ${dueTime}`}</span> : null}
        <span className="agenda-class-modality agenda-assignment-badge">
          {item.source?.documentId
            ? AGENDA_PAGE_COPY.PLAN_EVALUATION_BADGE
            : AGENDA_PAGE_COPY.ASSIGNMENT_BADGE}
        </span>
      </div>
      <div className="agenda-class-body">
        <strong className="agenda-class-title">{title}</strong>
        <div className="agenda-class-meta">
          {item.courseName ? <span>{item.courseName}</span> : null}
          {pointsLabel ? <span>{pointsLabel}</span> : null}
        </div>
      </div>
    </li>
  );
}

/** Weekly agenda panel displaying confirmed classes in America/Caracas time. */
export function WeeklyAgendaPanel({ onSessionExpired }: WeeklyAgendaPanelProps) {
  const [periods, setPeriods] = useState<AcademicOptionItem[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [weekOffset, setWeekOffset] = useState(0);
  const [classes, setClasses] = useState<AgendaClassOccurrence[]>([]);
  const [evaluations, setEvaluations] = useState<AgendaEvaluationItem[]>([]);
  const [freeWindows, setFreeWindows] = useState<AgendaFreeWindow[]>([]);
  const [academicDates, setAcademicDates] = useState<AgendaAcademicDate[]>([]);
  const [status, setStatus] = useState<AgendaStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string>(AGENDA_PAGE_COPY.ERROR_GENERIC);
  const [reloadToken, setReloadToken] = useState(0);

  const weekRange = useMemo(() => getCaracasWeekRange(new Date(), weekOffset), [weekOffset]);
  const dayGroups = useMemo(
    () => groupClassesByCaracasDay(classes, evaluations, freeWindows, academicDates),
    [classes, evaluations, freeWindows, academicDates],
  );

  useEffect(() => {
    let isCancelled = false;
    setStatus('loading');

    getNotesImportOptions()
      .then((catalog) => {
        if (isCancelled) {
          return;
        }
        setPeriods(catalog.periods);
        if (catalog.periods.length === 0) {
          setStatus('no_periods');
          return;
        }
        setSelectedPeriodId((current) => current || catalog.periods[0].id);
      })
      .catch((error: unknown) => {
        if (isCancelled) {
          return;
        }
        if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
          onSessionExpired();
          return;
        }
        setErrorMessage(mapAgendaErrorMessage(error));
        setStatus('error');
      });

    return () => {
      isCancelled = true;
    };
  }, [onSessionExpired, reloadToken]);

  useEffect(() => {
    if (!selectedPeriodId) {
      return undefined;
    }

    let isCancelled = false;
    setStatus('loading');

    queryAgenda({
      periodId: selectedPeriodId,
      from: weekRange.from,
      to: weekRange.to,
    })
      .then((response) => {
        if (isCancelled) {
          return;
        }
        const nextEvaluations = Array.isArray(response.data.evaluations)
          ? response.data.evaluations
          : [];
        const nextFreeWindows = Array.isArray(response.data.freeWindows)
          ? response.data.freeWindows
          : [];
        const nextAcademicDates = Array.isArray(response.data.academicDates)
          ? response.data.academicDates
          : [];
        const hasNonTeachingDates = nextAcademicDates.some((item) => item.nonTeaching);
        if (hasNoConfirmedSchedule(response.meta)) {
          setClasses([]);
          setEvaluations(nextEvaluations);
          setFreeWindows([]);
          setAcademicDates(nextAcademicDates);
          setStatus('no_confirmed_schedule');
          return;
        }
        if (
          response.data.classes.length === 0 &&
          nextEvaluations.length === 0 &&
          !hasNonTeachingDates
        ) {
          setClasses([]);
          setEvaluations([]);
          setFreeWindows([]);
          setAcademicDates([]);
          setStatus('empty_week');
          return;
        }
        setClasses(response.data.classes);
        setEvaluations(nextEvaluations);
        setFreeWindows(nextFreeWindows);
        setAcademicDates(nextAcademicDates);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (isCancelled) {
          return;
        }
        if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
          onSessionExpired();
          return;
        }
        setClasses([]);
        setEvaluations([]);
        setFreeWindows([]);
        setAcademicDates([]);
        setErrorMessage(mapAgendaErrorMessage(error));
        setStatus('error');
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedPeriodId, weekRange.from, weekRange.to, onSessionExpired, reloadToken]);

  const handleRetry = useCallback((): void => {
    setReloadToken((token) => token + 1);
  }, []);

  return (
    <section className="agenda-panel" aria-label={AGENDA_PAGE_COPY.TITLE}>
      <div className="agenda-toolbar">
        <div className="agenda-week-controls">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setWeekOffset((offset) => offset - 1)}
          >
            {AGENDA_PAGE_COPY.PREV_WEEK_BUTTON}
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setWeekOffset(0)}
          >
            {AGENDA_PAGE_COPY.CURRENT_WEEK_BUTTON}
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setWeekOffset((offset) => offset + 1)}
          >
            {AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON}
          </button>
        </div>

        <div className="agenda-toolbar-meta">
          <span className="agenda-week-range" aria-label={AGENDA_PAGE_COPY.WEEK_RANGE_LABEL}>
            {weekRange.label}
          </span>
          {periods.length > 1 ? (
            <label className="agenda-period-select">
              <span className="visually-hidden">{AGENDA_PAGE_COPY.PERIOD_LABEL}</span>
              <select
                value={selectedPeriodId}
                onChange={(event) => setSelectedPeriodId(event.target.value)}
              >
                {periods.map((period) => (
                  <option key={period.id} value={period.id}>
                    {period.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      <p className="agenda-timezone-notice">{AGENDA_PAGE_COPY.TIME_ZONE_NOTICE}</p>

      <CanvasConnectionCard onSessionExpired={onSessionExpired} onSynced={handleRetry} />
      <GoogleCalendarConnectionCard onSessionExpired={onSessionExpired} />
      <EvaluationPlanCard onSessionExpired={onSessionExpired} onChanged={handleRetry} />

      {status === 'loading' ? <LoadingState message={AGENDA_PAGE_COPY.LOADING} /> : null}

      {status === 'error' ? <ErrorState message={errorMessage} onRetry={handleRetry} /> : null}

      {status === 'no_periods' ? (
        <div className="agenda-state-card" role="status" aria-live="polite">
          <p>{AGENDA_PAGE_COPY.NO_PERIODS_MESSAGE}</p>
        </div>
      ) : null}

      {status === 'no_confirmed_schedule' ? (
        <div className="agenda-state-card" role="status" aria-live="polite">
          <h2 className="agenda-state-title">{AGENDA_PAGE_COPY.NO_SCHEDULE_TITLE}</h2>
          <p>{AGENDA_PAGE_COPY.NO_SCHEDULE_MESSAGE}</p>
        </div>
      ) : null}

      {status === 'empty_week' ? (
        <div className="agenda-state-card" role="status" aria-live="polite">
          <h2 className="agenda-state-title">{AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE}</h2>
          <p>{AGENDA_PAGE_COPY.EMPTY_WEEK_MESSAGE}</p>
        </div>
      ) : null}

      {(status === 'ready' || status === 'no_confirmed_schedule') && dayGroups.length > 0 ? (
        <div className="agenda-days" aria-label={AGENDA_PAGE_COPY.DAY_LIST_LABEL}>
          {dayGroups.map((group) => (
            <section key={group.dateKey} className="agenda-day-group">
              <h2 className="agenda-day-heading">{group.heading}</h2>
              {group.nonTeachingDates.map((item) => (
                <p key={item.academicDateId} className="agenda-timezone-notice">
                  {`${AGENDA_PAGE_COPY.NON_TEACHING_DAY_PREFIX} ${item.title}`}
                </p>
              ))}
              {classes.length > 0 && group.freeWindows.length > 0 ? (
                <p className="agenda-timezone-notice">
                  {`${AGENDA_PAGE_COPY.FREE_WINDOWS_PREFIX} ${formatFreeWindows(group.freeWindows)}`}
                </p>
              ) : null}
              {group.classes.length > 0 || group.evaluations.length > 0 ? (
                <ul className="agenda-class-list">
                  {group.classes.map((item) => (
                    <ClassItemCard key={item.classId} item={item} />
                  ))}
                  {group.evaluations.map((evaluation, index) => (
                    <EvaluationItemCard
                      key={evaluation.evaluationId ?? `${group.dateKey}-eval-${index}`}
                      item={evaluation}
                    />
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}
