import { useId, useState } from 'react';
import { saveAcademicReference } from '../api/chat-api-client';
import type { AcademicOptionItem, SubjectOptionItem } from '../api/chat-api.types';
import { ADMIN_FORM_COPY } from '../constants/copy';
import type { SourceFields } from '../utils/academic-reference';
import { buildSource, toCaracasInstant } from '../utils/academic-reference';
import { AdminSaveRow, useAdminSave } from './AdminSaveRow';
import { FormField, FormSelect } from './FormField';

const EMPTY_SOURCE: SourceFields = { title: '', validFrom: '', validUntil: '' };
const EMPTY_DATE = { title: '', campus: '', startAt: '', endAt: '', nonTeaching: true };
const EMPTY_EVALUATION = {
  periodId: '',
  subjectId: '',
  courseOfferingId: '',
  title: '',
  kind: '',
  dueAt: '',
  weightPercent: '',
};

/** Form that adds a holiday or another date to the academic calendar. */
export function AdminAcademicDateForm() {
  const [fields, setFields] = useState(EMPTY_DATE);
  const [source, setSource] = useState(EMPTY_SOURCE);

  const { handleSubmit, ...saveState } = useAdminSave(async () => {
    const academicDateId = crypto.randomUUID();
    await saveAcademicReference(academicDateId, {
      expectedVersion: 0,
      kind: 'academic_date',
      record: {
        academicDateId,
        title: fields.title.trim(),
        campus: fields.campus.trim(),
        startAt: toCaracasInstant(fields.startAt),
        endAt: toCaracasInstant(fields.endAt),
        nonTeaching: fields.nonTeaching,
        source: buildSource(academicDateId, source),
      },
    });
    setFields(EMPTY_DATE);
  });

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)}>
      <p className="helper-text">{ADMIN_FORM_COPY.DATE_DESCRIPTION}</p>
      <div className="form-grid">
        <FormField
          label={ADMIN_FORM_COPY.DATE_TITLE}
          value={fields.title}
          onChange={(event) => setFields({ ...fields, title: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.CAMPUS}
          value={fields.campus}
          onChange={(event) => setFields({ ...fields, campus: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.DATE_START}
          type="datetime-local"
          value={fields.startAt}
          onChange={(event) => setFields({ ...fields, startAt: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.DATE_END}
          type="datetime-local"
          min={fields.startAt}
          value={fields.endAt}
          onChange={(event) => setFields({ ...fields, endAt: event.target.value })}
          required
        />
      </div>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={fields.nonTeaching}
          onChange={(event) => setFields({ ...fields, nonTeaching: event.target.checked })}
        />
        {ADMIN_FORM_COPY.DATE_NON_TEACHING}
      </label>
      <AdminSaveRow source={source} onSourceChange={setSource} {...saveState} />
    </form>
  );
}

/** Form that registers an official evaluation of a subject. */
export function AdminEvaluationForm({
  periods,
  subjects,
}: {
  periods: readonly AcademicOptionItem[];
  subjects: readonly SubjectOptionItem[];
}) {
  const subjectListId = useId();
  const [fields, setFields] = useState(EMPTY_EVALUATION);
  const [source, setSource] = useState(EMPTY_SOURCE);

  const { handleSubmit, ...saveState } = useAdminSave(async () => {
    const evaluationId = crypto.randomUUID();
    await saveAcademicReference(evaluationId, {
      expectedVersion: 0,
      kind: 'evaluation',
      record: {
        evaluationId,
        periodId: fields.periodId,
        subjectId: fields.subjectId.trim(),
        courseOfferingId: fields.courseOfferingId.trim(),
        title: fields.title.trim(),
        kind: fields.kind.trim(),
        dueAt: toCaracasInstant(fields.dueAt),
        weightPercent: fields.weightPercent ? Number(fields.weightPercent) : null,
        state: 'scheduled',
        version: 1,
        source: buildSource(evaluationId, source),
      },
    });
    setFields({ ...fields, title: '', kind: '', dueAt: '', weightPercent: '' });
  });

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)}>
      <p className="helper-text">{ADMIN_FORM_COPY.EVALUATION_DESCRIPTION}</p>
      <div className="form-grid">
        <FormSelect
          label={ADMIN_FORM_COPY.EVALUATION_PERIOD}
          value={fields.periodId}
          onChange={(event) => setFields({ ...fields, periodId: event.target.value })}
          required
        >
          <option value="" />
          {periods.map((period) => (
            <option key={period.id} value={period.id}>
              {period.label}
            </option>
          ))}
        </FormSelect>
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_SUBJECT}
          list={subjectListId}
          value={fields.subjectId}
          onChange={(event) => setFields({ ...fields, subjectId: event.target.value })}
          required
        >
          <datalist id={subjectListId}>
            {subjects
              .filter((subject) => subject.periodId === fields.periodId)
              .map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.label}
                </option>
              ))}
          </datalist>
        </FormField>
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_SECTION}
          value={fields.courseOfferingId}
          onChange={(event) => setFields({ ...fields, courseOfferingId: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_TITLE}
          value={fields.title}
          onChange={(event) => setFields({ ...fields, title: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_KIND}
          value={fields.kind}
          onChange={(event) => setFields({ ...fields, kind: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_DUE}
          type="datetime-local"
          value={fields.dueAt}
          onChange={(event) => setFields({ ...fields, dueAt: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.EVALUATION_WEIGHT}
          type="number"
          min={0}
          max={100}
          step="any"
          value={fields.weightPercent}
          onChange={(event) => setFields({ ...fields, weightPercent: event.target.value })}
        />
      </div>
      <AdminSaveRow source={source} onSourceChange={setSource} {...saveState} />
    </form>
  );
}
