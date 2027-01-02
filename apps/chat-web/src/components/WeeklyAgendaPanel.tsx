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
  getCaracasDateKey,
  getCaracasWeekRange,
  groupClassesByCaracasDay,
  hasNoConfirmedSchedule,
} from '../utils/agenda-week';
import { AgendaSkeleton } from './AgendaSkeleton';
import { CanvasConnectionCard } from './CanvasConnectionCard';
import { ErrorState } from './ErrorState';
import { EvaluationPlanCard } from './EvaluationPlanCard';
import { GoogleCalendarConnectionCard } from './GoogleCalendarConnectionCard';
import { Icon } from './Icon';
import { TabPanel, Tabs, type TabOption } from './Tabs';

type AgendaTab = 'week' | 'evaluations' | 'connections';

const AGENDA_TABS: readonly TabOption<AgendaTab>[] = [
  { id: 'week', label: AGENDA_PAGE_COPY.TAB_WEEK },
  { id: 'evaluations', label: AGENDA_PAGE_COPY.TAB_EVALUATIONS },
  { id: 'connections', label: AGENDA_PAGE_COPY.TAB_CONNECTIONS },
];

/** Google sends the student back with this parameter; its result lives in Connections. */
const CALENDAR_RETURN_PARAM = 'googleCalendar';

function getInitialTab(): AgendaTab {
  return new URLSearchParams(window.location.search).has(CALENDAR_RETURN_PARAM)
    ? 'connections'
    : 'week';
}

interface WeeklyAgendaPanelProps {
  onSessionExpired: () => void;
}

type AgendaStatus =
  'loading' | 'ready' | 'empty_week' | 'no_confirmed_schedule' | 'no_periods' | 'error';

const MODALITY_LABELS: Record<ClassModality, string> = {
  [ClassModality.IN_PERSON]: AGENDA_PAGE_COPY.MODALITY_IN_PERSON,
  [ClassModality.ONLINE]: AGENDA_PAGE_COPY.MODALITY_ONLINE,
  [ClassModality.HYBRID]: AGENDA_PAGE_COPY.MODALITY_HYBRID,
  [ClassModality.UNKNOWN]: AGENDA_PAGE_COPY.MODALITY_UNKNOWN,
};

const STATUS_NOTICES: Partial<Record<AgendaStatus, { title?: string; message: string }>> = {
  no_periods: { message: AGENDA_PAGE_COPY.NO_PERIODS_MESSAGE },
  no_confirmed_schedule: {
    title: AGENDA_PAGE_COPY.NO_SCHEDULE_TITLE,
    message: AGENDA_PAGE_COPY.NO_SCHEDULE_MESSAGE,
  },
  empty_week: {
    title: AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE,
    message: AGENDA_PAGE_COPY.EMPTY_WEEK_MESSAGE,
  },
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
  const details = [
    MODALITY_LABELS[item.modality],
    item.room ? `${AGENDA_PAGE_COPY.ROOM_LABEL}: ${item.room}` : null,
    item.teacher ? `${AGENDA_PAGE_COPY.TEACHER_LABEL}: ${item.teacher}` : null,
  ].filter((detail) => detail !== null);

  return (
    <li className="agenda-item">
      <span className="mark mark-class" aria-hidden="true" />
      <span className="agenda-time">
        {`${formatCaracasTime(item.startAt)} – ${formatCaracasTime(item.endAt)}`}
      </span>
      <div className="item-text">
        <strong className="item-title">{item.title}</strong>
        <span className="agenda-details">
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
        </span>
      </div>
    </li>
  );
}

function EvaluationItemCard({ item }: { item: AgendaEvaluationItem }) {
  return (
    <li className="agenda-item">
      <span className="mark mark-evaluation" aria-hidden="true" />
      <span className="agenda-time">
        {item.dueAt
          ? `${AGENDA_PAGE_COPY.ASSIGNMENT_DUE_PREFIX} ${formatCaracasTime(item.dueAt)}`
          : null}
      </span>
      <div className="item-text">
        <strong className="item-title">
          {item.title?.trim() || AGENDA_PAGE_COPY.ASSIGNMENT_FALLBACK_TITLE}
        </strong>
        <span className="agenda-details">
          {item.courseName ? <span>{item.courseName}</span> : null}
          <span>
            {item.source?.documentId
              ? AGENDA_PAGE_COPY.PLAN_EVALUATION_BADGE
              : AGENDA_PAGE_COPY.ASSIGNMENT_BADGE}
          </span>
          {typeof item.pointsPossible === 'number' ? (
            <span>{`${item.pointsPossible} ${AGENDA_PAGE_COPY.ASSIGNMENT_POINTS_SUFFIX}`}</span>
          ) : null}
        </span>
      </div>
    </li>
  );
}

/** Weekly agenda panel displaying confirmed classes in America/Caracas time. */
export function WeeklyAgendaPanel({ onSessionExpired }: WeeklyAgendaPanelProps) {
  const [activeTab, setActiveTab] = useState<AgendaTab>(getInitialTab);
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

  const notice = STATUS_NOTICES[status];
  const todayKey = getCaracasDateKey(new Date().toISOString());

  const handleRetry = useCallback((): void => {
    setReloadToken((token) => token + 1);
  }, []);

  return (
    <>
      <Tabs
        label={AGENDA_PAGE_COPY.TABS_LABEL}
        options={AGENDA_TABS}
        active={activeTab}
        onChange={setActiveTab}
      />

      <TabPanel id="week" active={activeTab}>
        <div className="agenda-toolbar">
          <span className="agenda-range" aria-label={AGENDA_PAGE_COPY.WEEK_RANGE_LABEL}>
            {weekRange.label}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={AGENDA_PAGE_COPY.PREV_WEEK_BUTTON}
            title={AGENDA_PAGE_COPY.PREV_WEEK_BUTTON}
            onClick={() => setWeekOffset((offset) => offset - 1)}
          >
            <Icon name="previous" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON}
            title={AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON}
            onClick={() => setWeekOffset((offset) => offset + 1)}
          >
            <Icon name="next" />
          </button>
          <button type="button" className="button button-quiet" onClick={() => setWeekOffset(0)}>
            {AGENDA_PAGE_COPY.CURRENT_WEEK_BUTTON}
          </button>
          {periods.length > 1 ? (
            <label className="agenda-period">
              <span className="visually-hidden">{AGENDA_PAGE_COPY.PERIOD_LABEL}</span>
              <select
                className="input"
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

        {status === 'loading' ? <AgendaSkeleton /> : null}
        {status === 'error' ? <ErrorState message={errorMessage} onRetry={handleRetry} /> : null}

        {notice ? (
          <div className="empty-state" role="status" aria-live="polite">
            {notice.title ? <h2 className="section-title">{notice.title}</h2> : null}
            <p className="helper-text">{notice.message}</p>
          </div>
        ) : null}

        {(status === 'ready' || status === 'no_confirmed_schedule') && dayGroups.length > 0 ? (
          <div className="agenda-days" aria-label={AGENDA_PAGE_COPY.DAY_LIST_LABEL}>
            {dayGroups.map((group) => (
              <section key={group.dateKey} className="agenda-day">
                <h2
                  className="agenda-day-heading"
                  aria-label={group.heading}
                  aria-current={group.dateKey === todayKey ? 'date' : undefined}
                >
                  <span className="agenda-day-number">{Number(group.dateKey.slice(-2))}</span>
                  <span>{group.heading.split(',')[0]}</span>
                </h2>
                <div className="agenda-day-items">
                  {group.nonTeachingDates.map((item) => (
                    <p key={item.academicDateId} className="agenda-note">
                      <span className="mark mark-free" aria-hidden="true" />
                      {`${AGENDA_PAGE_COPY.NON_TEACHING_DAY_PREFIX} ${item.title}`}
                    </p>
                  ))}
                  {group.classes.length > 0 || group.evaluations.length > 0 ? (
                    <ul className="agenda-list">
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
                  {classes.length > 0 && group.freeWindows.length > 0 ? (
                    <p className="agenda-note">
                      <span className="mark mark-free" aria-hidden="true" />
                      {`${AGENDA_PAGE_COPY.FREE_WINDOWS_PREFIX} ${formatFreeWindows(group.freeWindows)}`}
                    </p>
                  ) : null}
                </div>
              </section>
            ))}
          </div>
        ) : null}
      </TabPanel>

      <TabPanel id="evaluations" active={activeTab}>
        <EvaluationPlanCard onSessionExpired={onSessionExpired} onChanged={handleRetry} />
      </TabPanel>

      <TabPanel id="connections" active={activeTab}>
        <CanvasConnectionCard onSessionExpired={onSessionExpired} onSynced={handleRetry} />
        <GoogleCalendarConnectionCard onSessionExpired={onSessionExpired} />
      </TabPanel>
    </>
  );
}
