import { useState } from 'react';
import { saveAcademicReference } from '../api/chat-api-client';
import { AcademicResourceKind } from '../api/chat-api.types';
import type { ResourceItem, ResourceWeeklyWindow } from '../api/chat-api.types';
import { RESOURCE_KIND_LABELS, WEEKDAY_LABELS } from '../constants/academic-labels';
import { ADMIN_FORM_COPY } from '../constants/copy';
import { buildSource, splitList } from '../utils/academic-reference';
import { CARACAS_TIME_ZONE } from '../utils/agenda-week';
import { AdminSaveRow, useAdminSave } from './AdminSaveRow';
import { FormField, FormSelect } from './FormField';
import { Icon } from './Icon';

const NEW_WINDOW: ResourceWeeklyWindow = {
  dayOfWeek: 1,
  startLocalTime: '08:00',
  endLocalTime: '17:00',
  timeZone: CARACAS_TIME_ZONE,
};

/** Form that creates a campus resource or edits an existing one. */
export function AdminResourceForm({
  resource,
  onSaved,
}: {
  resource?: ResourceItem;
  onSaved: () => void;
}) {
  const [fields, setFields] = useState({
    kind: resource?.kind ?? AcademicResourceKind.LABORATORY,
    name: resource?.name ?? '',
    campus: resource?.campus ?? '',
    location: resource?.location ?? '',
    capacity: resource?.capacity?.toString() ?? '',
    capabilities: resource?.capabilities.join(', ').replaceAll('_', ' ') ?? '',
    conditions: resource?.conditions.join('; ') ?? '',
  });
  const [windows, setWindows] = useState<ResourceWeeklyWindow[]>(resource?.weeklyWindows ?? []);
  const [source, setSource] = useState({
    title: resource?.source.title ?? '',
    validFrom: resource?.source.validFrom ?? '',
    validUntil: resource?.source.validUntil ?? '',
  });

  const updateWindow = (index: number, patch: Partial<ResourceWeeklyWindow>): void => {
    setWindows(
      windows.map((item, position) => (position === index ? { ...item, ...patch } : item)),
    );
  };

  const { handleSubmit, ...saveState } = useAdminSave(async () => {
    const resourceId = resource?.resourceId ?? crypto.randomUUID();
    await saveAcademicReference(resourceId, {
      expectedVersion: resource?.source.version ?? 0,
      kind: 'resource',
      record: {
        resourceId,
        kind: fields.kind,
        name: fields.name.trim(),
        campus: fields.campus.trim(),
        location: fields.location.trim(),
        ...(fields.capacity ? { capacity: Number(fields.capacity) } : {}),
        capabilities: splitList(fields.capabilities, ',').map((item) =>
          item.replaceAll(/\s+/g, '_'),
        ),
        weeklyWindows: windows,
        conditions: splitList(fields.conditions, ';'),
        requiresOnSiteConfirmation: true,
        knownExceptions: resource?.knownExceptions ?? [],
        source: buildSource(resourceId, source, resource?.source),
      },
    });
    onSaved();
  });

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="form-grid">
        <FormField
          label={ADMIN_FORM_COPY.NAME}
          value={fields.name}
          onChange={(event) => setFields({ ...fields, name: event.target.value })}
          required
        />
        <FormSelect
          label={ADMIN_FORM_COPY.KIND}
          value={fields.kind}
          onChange={(event) =>
            setFields({ ...fields, kind: event.target.value as AcademicResourceKind })
          }
        >
          {Object.values(AcademicResourceKind).map((kind) => (
            <option key={kind} value={kind}>
              {RESOURCE_KIND_LABELS[kind]}
            </option>
          ))}
        </FormSelect>
        <FormField
          label={ADMIN_FORM_COPY.CAMPUS}
          value={fields.campus}
          onChange={(event) => setFields({ ...fields, campus: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.LOCATION}
          value={fields.location}
          onChange={(event) => setFields({ ...fields, location: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.CAPACITY}
          type="number"
          min={1}
          value={fields.capacity}
          onChange={(event) => setFields({ ...fields, capacity: event.target.value })}
        />
      </div>
      <FormField
        label={ADMIN_FORM_COPY.CAPABILITIES}
        value={fields.capabilities}
        onChange={(event) => setFields({ ...fields, capabilities: event.target.value })}
      />
      <FormField
        label={ADMIN_FORM_COPY.CONDITIONS}
        value={fields.conditions}
        onChange={(event) => setFields({ ...fields, conditions: event.target.value })}
      />

      <h3 className="section-title">{ADMIN_FORM_COPY.SCHEDULE}</h3>
      {windows.length === 0 ? (
        <p className="helper-text">{ADMIN_FORM_COPY.SCHEDULE_EMPTY}</p>
      ) : null}
      {windows.map((window, index) => (
        <div key={index} className="schedule-row">
          <FormSelect
            label={ADMIN_FORM_COPY.DAY}
            value={window.dayOfWeek}
            onChange={(event) => updateWindow(index, { dayOfWeek: Number(event.target.value) })}
          >
            {Object.entries(WEEKDAY_LABELS).map(([day, label]) => (
              <option key={day} value={day}>
                {label}
              </option>
            ))}
          </FormSelect>
          <FormField
            label={ADMIN_FORM_COPY.FROM}
            type="time"
            value={window.startLocalTime}
            onChange={(event) => updateWindow(index, { startLocalTime: event.target.value })}
            required
          />
          <FormField
            label={ADMIN_FORM_COPY.TO}
            type="time"
            value={window.endLocalTime}
            onChange={(event) => updateWindow(index, { endLocalTime: event.target.value })}
            required
          />
          <button
            type="button"
            className="icon-button"
            aria-label={`${ADMIN_FORM_COPY.REMOVE_WINDOW} ${index + 1}`}
            title={ADMIN_FORM_COPY.REMOVE_WINDOW}
            onClick={() => setWindows(windows.filter((_, position) => position !== index))}
          >
            <Icon name="trash" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button button-text"
        onClick={() => setWindows([...windows, windows.at(-1) ?? NEW_WINDOW])}
      >
        <Icon name="plus" />
        {ADMIN_FORM_COPY.ADD_WINDOW}
      </button>

      <AdminSaveRow source={source} onSourceChange={setSource} {...saveState} />
    </form>
  );
}
