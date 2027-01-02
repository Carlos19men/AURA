import { captured, publications as papers, publicationText, sampleText, tutoringSlot } from './sample.js';

const el = (id) => document.getElementById(id);
const main = el('main');
const dialog = document.querySelector('dialog');
document.querySelector('.skip').onclick = (event) => {
  event.preventDefault();
  main.focus();
};
const symbols = {
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  book: '<path d="M12 6Q6 3 2 5v14q4-2 10 1 6-3 10-1V5q-4-2-10 1v14"/><path d="M6 9h2m8 0h2"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2"/>',
  reset: '<path d="M4 9a8.5 8.5 0 1 1 1 9M4 4v6h6"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h1m3 0h1M7 17h2m3 0h1"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5Zm4 2v5q6 5 12 0v-5m4-2v7"/>',
  coffee: '<path d="M3 9h14v5q0 6-7 6t-7-6Zm14 1h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2"/>',
  forward: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  edit: '<path d="m4 16-1 5 5-1L21 7l-4-4ZM14 6l4 4"/>',
  file: '<path d="M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6m-6 4h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  plus: '<path d="M4 12h16m-8-8v16"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
};
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">${symbols[name]}</svg>`;
}
for (const tag of document.querySelectorAll('[data-icon]')) tag.outerHTML = icon(tag.dataset.icon);
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const heading = (title, note, action = '') =>
  `<div class="heading"><div><h1>${escape(title)}</h1><p>${escape(note)}</p></div>${action}</div>`;
const hint = (text, type = '') =>
  `<div class="note ${type}">${icon('info')}<span>${escape(text)}</span></div>`;
const day = (n) => new Date(Date.now() + (24 * n - 4) * 3600_000).toISOString().slice(0, 10);
const fmt = (value, options) =>
  new Date(value).toLocaleString('es-VE', { timeZone: 'America/Caracas', ...options });
const date = (v) => fmt(v, { day: 'numeric', month: 'long', weekday: 'long' });
const short = (v, second) =>
  fmt(v, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second, hourCycle: 'h23' });
const time = (v) => fmt(v, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const minutes = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 60000);
const duration = (v) =>
  [v >= 60 && Math.floor(v / 60) + ' h', (v % 60 || !v) && (v % 60) + ' min'].filter(Boolean).join(' ');
const errors = {
  INVALID_REQUEST: 'Revise la fecha de evaluación y las horas de inicio y fin.',
  INVALID_SCHEDULE: 'Revise las fechas, el peso y la duración mínima.',
  SESSION_ENDED: 'La sesión local terminó. Recargue la página para iniciar otra.',
  EXPIRED_APPROVAL: 'La vista previa venció. Revise el horario y vuelva a confirmar.',
  PLAN_NOT_FOUND: 'El plan no está disponible en esta sesión.',
  REVIEW_NOT_FOUND: 'La revisión no está disponible en esta sesión.',
  TOO_MANY_REQUESTS: 'Se alcanzó el límite de consultas. Espere un minuto antes de continuar.',
  INVALID_SIZE: 'Seleccione un archivo de 1 byte a 10 MiB.',
  UNREADABLE_OR_OVERSIZED_DRAFT: 'No se pudo leer el texto. Compruebe el formato y el límite de 100 citas.',
  REVIEW_UNAVAILABLE: 'No se pudo completar la consulta de fuentes. Puede iniciar otra revisión.',
  REVIEW_TIMEOUT: 'La revisión superó los cinco minutos. Puede volver a intentarlo.',
  DOCUMENT_ACCESS_DENIED: 'El documento ya no está disponible. Vuelva a seleccionarlo.',
};
async function request(path, body, key, reuse = false) {
  const options =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: key
            ? { 'x-review-key': key, 'x-example-audit': reuse ? 'yes' : 'no' }
            : { 'content-type': 'application/json' },
          body: key ? body : JSON.stringify(body),
        };
  const response = await fetch(path, { ...options, signal: AbortSignal.timeout(45000) }).catch((error) => {
    if (error.name === 'TimeoutError')
      throw new Error(
        'La respuesta tardó demasiado. Compruebe el historial antes de iniciar otra operación.',
      );
    throw new Error('No se pudo conectar con AURA. Compruebe que la sesión local sigue abierta.');
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(errors[result.code] || 'No se pudo completar la operación. Inténtelo de nuevo.');
  return result;
}

let screen = 0,
  timer,
  notification;
function notify(text) {
  clearTimeout(notification);
  el('toast').textContent = text;
  notification = setTimeout(() => (el('toast').textContent = ''), 5500);
}
function modal(title, content) {
  el('dialog-title').textContent = title;
  el('dialog-content').innerHTML = content;
  dialog.showModal();
}
el('close').onclick = () => dialog.close();
dialog.onclose = () => {
  if (dialog.open) return;
  // Release the previous confirmation handler and its file when the dialog closes.
  dialog.oncancel = null;
  el('dialog-title').textContent = '';
  el('dialog-content').replaceChildren();
};
el('help').onclick = () =>
  modal(
    'Sesión local',
    `<p>ChronoStudy calcula y guarda versiones del plan. VeritasAcademia usa ejemplos ficticios y una copia local de dos publicaciones de PLOS ONE. Solo se abre la revista si sigue un enlace.</p>
  <p>La sesión usa una identidad temporal. Boomerang y RefCheck aportan ejemplos ficticios si los activa. No se accede a su cuenta universitaria ni a su agenda.</p>
  <p>El historial pertenece a este navegador y se elimina al detener la demostración. Las descargas permanecen en su equipo.</p>`,
  );
function confirmAction(title, content, label, action, retry) {
  modal(
    title,
    content +
      `<p role="alert" id="action-error"></p><div class="buttons"><button id="cancel">Cancelar</button><button class="primary" id="accept">${label}</button></div>`,
  );
  el('cancel').onclick = () => dialog.close();
  let busy = false;
  dialog.oncancel = (event) => {
    if (busy) event.preventDefault();
  };
  el('accept').onclick = async () => {
    const controls = dialog.querySelectorAll('button');
    const accept = el('accept');
    const message = el('action-error');
    busy = true;
    accept.textContent = 'Enviando…';
    message.textContent = '';
    controls.forEach((button) => (button.disabled = true));
    try {
      const url = await action();
      dialog.close();
      location.hash = url;
    } catch (error) {
      message.textContent = error.message;
      if (error.message === errors.EXPIRED_APPROVAL) {
        dialog.close();
        notify(error.message);
        retry?.();
      }
    } finally {
      busy = false;
      accept.textContent = label;
      controls.forEach((button) => (button.disabled = false));
    }
  };
}
const jobStatus = { queued: 'En cola', processing: 'En proceso', succeeded: 'Terminada', failed: 'Fallida' };
el('history').onclick = async () => {
  try {
    const entries = await request('/history');
    modal(
      'Historial de la sesión',
      entries.length
        ? `<div class="history">${entries
            .map((item) => {
              const review = Boolean(item.format);
              const title = review ? 'Revisión ' + item.format.toUpperCase() : item.topic;
              const description = review
                ? jobStatus[item.state]
                : item.parentId
                  ? 'Reajuste'
                  : 'Plan original';
              return `<a href="#${review ? 'review' : 'plan'}/${item.id}">${icon(review ? 'file' : 'calendar')}<span><b>${escape(title)}</b><small>${description} · ${short(item.createdAt, '2-digit')}</small></span>${icon('forward')}</a>`;
            })
            .join('')}</div>`
        : '<p>Los planes que guarde y las revisiones que autorice aparecerán aquí.</p>',
    );
    dialog.querySelectorAll('a').forEach((a) => (a.onclick = () => dialog.close()));
  } catch (error) {
    notify(error.message);
  }
};

async function download(path, button, hasPapers = false) {
  button.disabled = true;
  try {
    const { data, meta, refCheck } = await request(path);
    const bibliography = meta.warnings.filter(
      (line) => line.includes('vacía') || line.includes('omitidas') || /^(Corrección|Retiro) ·/.test(line),
    );
    if (data.mediaType === 'text/plain' && button.isConnected && bibliography.length) {
      el('omissions').textContent = bibliography.join('\n');
    }
    if (data.content) {
      const link = document.createElement('a');
      const parts =
        data.mediaType === 'text/plain'
          ? [
              hasPapers
                ? 'AURA · Demostración con copia local de Crossref del ' + captured + '\n'
                : 'AURA · Demostración con catálogo ficticio\n',
              refCheck ? 'Auditoría de ejemplo de RefCheck\n' : '',
              ...bibliography.map((line) => line + '\n'),
              '\n',
              data.content,
            ]
          : [data.content];
      link.href = URL.createObjectURL(new Blob(parts, { type: data.mediaType + ';charset=utf-8' }));
      link.download = data.mediaType === 'text/plain' ? 'demo-' + data.filename : data.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    notify(
      bibliography.at(-1) ||
        (data.mediaType === 'text/plain' ? 'Archivo de texto preparado.' : 'Calendario preparado.'),
    );
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
}

function example() {
  return {
    source: 'manual',
    periodId: 'demo',
    asOf: new Date().toISOString(),
    minimumMinutes: 25,
    assessments: [
      {
        evaluationId: 'exam',
        topic: 'Teoría de grafos',
        difficulty: 3,
        mastery: 2,
        weightPercent: 20,
        dueAt: day(2) + 'T10:00:00-04:00',
      },
    ],
    windows: [{ start: day(1) + 'T08:00:00-04:00', end: day(1) + 'T10:00:00-04:00' }],
    busy: [{ start: day(1) + 'T08:00:00-04:00', end: day(1) + 'T08:30:00-04:00' }],
  };
}

function totals(data) {
  const { estimatedMinutes, unscheduledMinutes } = data.effort[0];
  const count = data.sessions.length;
  return {
    assigned: estimatedMinutes - unscheduledMinutes,
    pending: unscheduledMinutes,
    sessions: count === 1 ? '1 sesión' : count + ' sesiones',
  };
}
function timeline(data, schedule, tutoring, saved = false) {
  const { assigned, pending, sessions } = totals(data);
  const window = schedule.windows[0];
  const topic = schedule.assessments[0].topic;
  const rows = [];
  const occupied = schedule.busy.map((span) => ({ ...span, label: 'Clase' }));
  if (tutoring) occupied.push({ ...tutoringSlot(window.start.slice(0, 10)), label: 'Tutoría · Boomerang' });
  for (const slot of occupied) {
    if (slot.start >= window.end || slot.end <= window.start) continue;
    rows.push({
      from: slot.start < window.start ? window.start : slot.start,
      to: slot.end > window.end ? window.end : slot.end,
      type: 'class',
      symbol: 'cap',
      label: slot.label,
    });
  }
  let pause = 0;
  data.sessions.forEach(({ interval }, index) => {
    const previous = data.sessions[index - 1]?.interval;
    if (
      previous &&
      minutes(previous.end, interval.start) === 10 &&
      !occupied.some(
        (slot) =>
          Date.parse(slot.start) < Date.parse(interval.start) &&
          Date.parse(slot.end) > Date.parse(previous.end),
      )
    ) {
      rows.push({ from: previous.end, to: interval.start, type: 'break', symbol: 'coffee', label: 'Pausa' });
      pause += 10;
    }
    rows.push({ from: interval.start, to: interval.end, type: 'study', symbol: 'book', label: topic });
  });
  rows.sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
  return `<div class="scene">
      <span>${saved ? 'Estudio programado' : 'Vista previa del plan'}</span>
      <strong>${duration(assigned)}</strong>
      <span>${sessions}${pause ? ' · ' + pause + ' min de pausa' : ''}</span>
    </div>
    <div class="agenda">
      <div class="date">${icon('calendar')}<h2>${date(window.start)}</h2></div>
      <ol class="timeline">${rows
        .map(
          (row) => `<li class="${row.type}">
        <div class="hours">${time(row.from)}<small>${time(row.to)}</small></div>
        <div class="line"></div>
        <div class="event">${icon(row.symbol)}<b>${escape(row.label)}</b><span>${minutes(row.from, row.to)} min</span></div>
      </li>`,
        )
        .join('')}</ol>
      ${
        pending
          ? hint(pending + ' min pendientes. Amplíe el horario para reservar más tiempo.', 'warning')
          : `<p class="ok">${icon('check')} Todo el tiempo de estudio está asignado.</p>`
      }
    </div>`;
}

const difficulty = ['Muy baja', 'Baja', 'Media', 'Alta', 'Muy alta'];
const mastery = ['Ninguno', 'Inicial', 'Básico', 'Intermedio', 'Avanzado', 'Completo'];
const select = (id, label, choices, value, base) =>
  `<label>${label}<select id="${id}">${choices
    .map(
      (name, i) =>
        `<option value="${i + base}" ${i + base === value ? 'selected' : ''}>${i + base} · ${name}</option>`,
    )
    .join('')}</select></label>`;
const clockInput = (id, label, value) =>
  `<label>${label}<input id="${id}" type="time" required value="${time(value)}"></label>`;
function edit(original, page) {
  const prior = original?.data;
  const schedule = original?.schedule || example();
  const exam = schedule.assessments[0],
    period = schedule.windows[0],
    occupied = schedule.busy[0];
  const action = prior
    ? `<a class="text" href="#plan/${prior.planId}">${icon('close')}Descartar cambios</a>`
    : `<button id="reset" class="text">${icon('reset')}Restablecer ejemplo</button>`;
  main.innerHTML =
    heading(
      prior ? 'Reajustar el plan' : 'Plan de estudio',
      prior
        ? 'Revise los cambios antes de guardar otra versión.'
        : 'Ajuste los datos para ver cómo se distribuye su tiempo de estudio.',
      action,
    ) +
    `<form class="columns" id="editor">
      <section class="panel fields">
        <h2>${icon('cap')}Evaluación</h2>
        <div class="row subject"><label>Tema<input id="topic" type="text" maxlength="128" required value="${escape(exam.topic)}"></label>
          <label>Fecha del examen<input id="due" type="date" min="${day(0)}" required value="${exam.dueAt.slice(0, 10)}"></label></div>
        <div class="row ratings"><label>Ponderación<span class="percent"><input id="weight" type="number" min="1" max="100" required value="${exam.weightPercent}"><span>%</span></span></label>
          ${select('difficulty', 'Dificultad', difficulty, exam.difficulty, 1)}
          ${select('mastery', 'Dominio', mastery, exam.mastery, 0)}</div>
        <hr>
        <div class="row-title"><h2>${icon('time')}Disponibilidad</h2><small>Caracas · UTC−4</small></div>
        <div class="row hours-row"><label>Día de estudio<input type="date" id="day" min="${day(0)}" value="${period.start.slice(0, 10)}" required></label>
          ${clockInput('from', 'Desde', period.start)}${clockInput('to', 'Hasta', period.end)}</div>
        <div class="busy-block">
          <label class="switch"><input type="checkbox" id="occupied" ${occupied ? 'checked' : ''}>Reservar tiempo para una clase</label>
          <div class="row" id="busy-fields">${clockInput('class-from', 'Inicio de clase', occupied?.start || period.start)}
            ${clockInput('class-to', 'Fin de clase', occupied?.end || period.end)}</div>
        </div>
        <details><summary>Opciones de estudio</summary><div class="row">
          ${clockInput('deadline', 'Hora del examen', exam.dueAt)}
          <label>Mínimo por sesión (min)<input id="minimum" type="number" required min="15" max="50" value="${schedule.minimumMinutes}"></label>
        </div><p class="caption">Sesiones de hasta 50 minutos, con al menos 10 minutos de separación. La estimación depende del peso, la dificultad y el dominio.</p>
        <label class="check"><input id="tutoring" type="checkbox" ${original?.tutoring ? 'checked' : ''}>Incluir tutoría de ejemplo de Boomerang (09:00–10:00)</label></details>
        ${
          prior?.sessions.length
            ? `<fieldset><legend>Sesiones perdidas</legend><p class="caption">Marque las sesiones que no completó.</p>${prior.sessions
                .map(
                  (s, i) =>
                    `<label class="check"><input type="checkbox" name="missed" value="${i}">${short(s.interval.start)} – ${time(s.interval.end)}</label>`,
                )
                .join('')}</fieldset>`
            : ''
        }
        <p id="invalid" role="alert"></p>
      </section>
      <section class="panel result" id="distribution" tabindex="-1" aria-label="Distribución del estudio">
        <div id="preview"></div><div class="actions">
          <button id="save" type="submit" class="primary" disabled>${prior ? 'Guardar nueva versión' : 'Guardar plan'}${icon('forward')}</button>
          <span id="summary" role="status" class="sr-only"></span>
        </div>
      </section>
    </form>`;
  const form = el('editor');
  const value = (id) => el(id).value;
  let current,
    generation = 0;
  function invalid(id, message) {
    throw Object.assign(new Error(message), { field: el(id) });
  }
  function validate() {
    const available = el('occupied').checked;
    el('busy-fields').hidden = !available;
    el('class-from').disabled = el('class-to').disabled = !available;
    const interval = (start, end) => ({
      start: value('day') + 'T' + value(start) + ':00-04:00',
      end: value('day') + 'T' + value(end) + ':00-04:00',
    });
    const dueAt = value('due') + 'T' + value('deadline') + ':00-04:00';
    const window = interval('from', 'to');
    const busy = interval('class-from', 'class-to');
    if (!value('topic').trim()) invalid('topic', 'Escriba el tema de la evaluación.');
    const field = form.querySelector('input:invalid');
    if (field) {
      const messages = {
        due: 'Elija una fecha de examen a partir de hoy.',
        day: 'Elija un día de estudio a partir de hoy.',
        weight: 'La ponderación manual debe ser un número entero del 1 al 100.',
        minimum: 'El mínimo por sesión debe ser un número entero de 15 a 50 minutos.',
        deadline: 'Indique la hora del examen en Opciones de estudio.',
        from: 'Indique la hora de inicio del estudio.',
        to: 'Indique la hora de fin del estudio.',
        'class-from': 'Indique la hora de inicio de la clase.',
        'class-to': 'Indique la hora de fin de la clase.',
      };
      invalid(field.id, messages[field.id] || 'Revise el campo señalado.');
    }
    if (window.start >= window.end) invalid('to', 'La hora de fin del estudio debe ser posterior al inicio.');
    if (available && busy.start >= busy.end)
      invalid('class-to', 'La clase debe terminar después de su inicio.');
    if (Date.parse(window.end) <= Date.now()) invalid('day', 'El horario ya pasó. Elija una franja futura.');
    if (Date.parse(dueAt) <= Math.max(Date.now(), Date.parse(window.start)))
      invalid(
        value('due') < value('day') ? 'due' : 'deadline',
        'Elija un horario de estudio anterior al examen. Puede ajustar la hora del examen en Opciones de estudio.',
      );
    return {
      ...schedule,
      asOf: new Date().toISOString(),
      minimumMinutes: +value('minimum'),
      assessments: [
        {
          ...exam,
          topic: value('topic').trim(),
          dueAt,
          difficulty: +value('difficulty'),
          mastery: +value('mastery'),
          weightPercent: +value('weight'),
        },
      ],
      windows: [window],
      busy: available ? [busy] : [],
    };
  }
  function update(delay = 180) {
    clearTimeout(timer);
    const stamp = ++generation;
    current = null;
    el('save').disabled = true;
    const previous = form.querySelector('[aria-invalid]');
    previous?.removeAttribute('aria-invalid');
    previous?.removeAttribute('aria-describedby');
    el('invalid').textContent = '';
    el('preview').setAttribute('aria-busy', 'true');
    timer = setTimeout(async () => {
      try {
        const next = validate();
        const input = { schedule: next, tutoring: el('tutoring').checked };
        if (prior) {
          input.parentId = prior.planId;
          input.missedSessionIds = Array.from(
            form.querySelectorAll('[name=missed]:checked'),
            (box) => prior.sessions[+box.value].sessionId,
          );
        }
        const result = await request('/preview', input);
        if (stamp !== generation || page !== screen) return;
        current = { ...result, schedule: next, tutoring: input.tutoring };
        el('preview').innerHTML = timeline(result.data, next, input.tutoring);
        const { assigned, pending, sessions } = totals(result.data);
        el('summary').textContent = `${sessions}, ${assigned} minutos de estudio y ${pending} pendientes.`;
        el('save').disabled = false;
      } catch (error) {
        if (stamp !== generation || page !== screen) return;
        const { field, message } = error;
        if (field) {
          field.setAttribute('aria-invalid', 'true');
          field.setAttribute('aria-describedby', 'invalid');
          field.closest('.row').after(el('invalid'));
          const details = field.closest('details');
          if (details) details.open = true;
          el('invalid').textContent = message;
        }
        el('preview').innerHTML =
          `<div class="empty">${icon('calendar')}<h2>${field ? 'Revise los datos' : 'Vista previa no disponible'}</h2>
          <p${field ? '' : ' role="alert"'}>${escape(message)}</p>
          <button type="button" id="recover">${field ? 'Ir al campo' : 'Volver a intentar'}</button></div>`;
        el('recover').onclick = () => {
          if (!field) return update(0);
          const details = field.closest('details');
          if (details) details.open = true;
          field.focus();
        };
        el('summary').textContent = '';
      } finally {
        if (stamp === generation && page === screen) el('preview').removeAttribute('aria-busy');
      }
    }, delay);
  }
  form.oninput = () => update();
  const jump = document.createElement('button');
  jump.type = 'button';
  jump.className = 'jump';
  jump.textContent = 'Ver horario';
  jump.onclick = () => {
    el('distribution').focus();
    el('distribution').scrollIntoView({ block: 'start' });
  };
  main.querySelector('.heading').append(jump);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!current) return;
    const { data, ticket, schedule: next } = current;
    const { assigned, pending, sessions } = totals(data);
    const exam = next.assessments[0];
    confirmAction(
      prior ? 'Guardar otra versión' : 'Guardar este plan',
      `<p><b>${escape(exam.topic)}</b> · ${date(next.windows[0].start)}</p>
        <p>${sessions} · ${assigned} min de estudio · ${pending} min pendientes.</p>
        <p>Examen el ${short(exam.dueAt)} (Caracas).</p>
        ${current.tutoring ? '<p>Se respetará la tutoría ficticia de Boomerang de 09:00 a 10:00.</p>' : ''}
        <p>${prior ? 'La versión anterior seguirá disponible. ' : ''}Se guardará en esta sesión local. El calendario personal se mantiene intacto.</p>`,
      'Confirmar y guardar',
      async () => 'plan/' + (await request('/confirm/' + ticket, {})).data.planId,
      () => {
        if (page === screen) update(0);
      },
    );
  };
  if (!prior)
    el('reset').onclick = () => {
      render();
      notify('Ejemplo restablecido.');
    };
  update(0);
}

function savedPlan(result) {
  const { data, schedule, parentId } = result;
  const exam = schedule.assessments[0];
  const { assigned, pending } = totals(data);
  main.innerHTML =
    heading(
      'Plan guardado',
      'Puede descargar el calendario o reajustar el horario sin perder esta versión.',
      `<a class="text" href="#chrono">${icon('plus')}Nuevo plan</a>`,
    ) +
    `<div class="columns saved">
    <section class="panel fields">
      <div class="row-title"><h2>${icon('cap')}${escape(exam.topic)}</h2><span class="badge">${parentId ? 'Reajuste' : 'Original'}</span></div>
      <dl>
        <div><dt>Examen</dt><dd>${short(exam.dueAt)} · Caracas</dd></div>
        <div><dt>Ponderación</dt><dd>${exam.weightPercent} %</dd></div>
        <div><dt>Dificultad</dt><dd>${exam.difficulty} · ${difficulty[exam.difficulty - 1]}</dd></div>
        <div><dt>Dominio</dt><dd>${exam.mastery} · ${mastery[exam.mastery]}</dd></div>
      </dl>
      <hr>
      <h2>${icon('target')}Tiempo estimado</h2>
      <dl>
        <div><dt>Estudio necesario</dt><dd>${assigned + pending} min</dd></div>
        <div><dt>Programado</dt><dd>${assigned} min</dd></div>
        <div><dt>Pendiente</dt><dd>${pending} min</dd></div>
      </dl>
      <div class="buttons"><a class="button" href="#edit/${data.planId}">${icon('edit')}Reajustar plan</a>
        ${parentId ? `<a class="text" href="#plan/${parentId}">${icon('history')}Versión anterior</a>` : ''}</div>
    </section>
    <section class="panel result" aria-label="Horario de estudio">
      ${timeline(data, schedule, result.tutoring, true)}
      <div class="actions"><button class="primary" id="calendar" ${assigned ? '' : 'disabled'}>${icon('download')}Descargar calendario (.ics)</button>
      <p class="caption">${assigned ? 'La copia incluye solo las sesiones de estudio. Si cambia el plan, importe la nueva versión.' : 'Reajuste el plan para asignar tiempo antes de descargarlo.'}</p></div>
    </section>
   </div>`;
  el('calendar').onclick = (event) => download('/plan/' + data.planId + '/calendar', event.currentTarget);
}

function draft(example, hasPapers) {
  const initial = example === 'new' ? '' : example === 'publicaciones' ? publicationText : sampleText;
  main.innerHTML =
    heading(
      'Revisión de fuentes',
      'Revise las afirmaciones y referencias de un borrador académico.',
      `<button class="text" id="reset">${icon('reset')}Restablecer ejemplo</button>`,
    ) +
    `<div class="columns">
      <section class="panel fields">
        <h2>${icon('file')}Borrador</h2>
        <div class="switcher"><button aria-pressed="true" id="paste">Editar texto</button><button aria-pressed="false" id="upload">Subir archivo</button></div>
        <div id="text"><label>Texto del borrador<textarea id="draft" maxlength="150000" rows="11" spellcheck="false" placeholder="Pegue aquí su texto.">${escape(initial)}</textarea></label>
        <p class="caption">Separe la bibliografía con el título «Referencias».</p>
        <a class="text source-link" id="papers" href="#veritas/publicaciones">Probar el caso de PLOS ONE${icon('forward')}</a>
        <p class="caption" id="snapshot">Ejemplo con dos artículos de PLOS ONE y una referencia ambigua. Copia local de Crossref del ${captured}.</p>
        <label class="check" id="audit"><input id="reuse" type="checkbox">Reutilizar la auditoría de ejemplo de RefCheck</label></div>
        <div id="file" hidden>
          <input type="file" accept=".pdf,.docx,.txt" id="input" hidden>
          <div class="drop" id="drop">${icon('upload')}<h3 id="filename">Arrastre su archivo aquí</h3>
            <p id="size">PDF con texto, DOCX o TXT · Hasta 10 MiB</p><div class="buttons">
              <button id="choose">Seleccionar archivo</button><button id="remove" class="text" hidden>Quitar</button>
            </div>
          </div>
          <p class="caption">Use un borrador autorizado con un máximo de 100 citas.</p>
        </div>
        <p role="alert" id="invalid"></p>
      </section>
      <section class="panel result">
        <div class="scene guide">${icon('book')}<strong>VeritasAcademia</strong><span>Revisión local</span></div>
        <div class="guide-body">
          <h2>Qué incluye el informe</h2>
          <ul class="features">
            <li>${icon('target')}<span>Afirmaciones que requieren respaldo.</span></li>
            <li>${icon('book')}<span>Coincidencias, avisos de corrección o retiro y estudios para comparar.</span></li>
            <li>${icon('download')}<span>Informe y bibliografías APA 7 e IEEE en archivos de texto.</span></li>
          </ul>
          ${hint(hasPapers ? 'Su borrador se procesa en este equipo. El catálogo local combina ejemplos ficticios y registros públicos guardados.' : 'Esta sesión solo dispone del catálogo ficticio.')}
        </div>
        <div class="actions"><button class="primary" id="review">Revisar borrador${icon('forward')}</button></div>
      </section>
    </div>`;
  let file,
    upload = false,
    key;
  function ready() {
    key = crypto.randomUUID();
    el('papers').hidden =
      !hasPapers || (el('draft').value !== sampleText && Boolean(el('draft').value.trim()));
    el('snapshot').hidden = !hasPapers || el('draft').value !== publicationText;
    el('audit').hidden = upload || el('draft').value !== sampleText;
    if (el('audit').hidden) el('reuse').checked = false;
    el('review').disabled = upload ? !file : !el('draft').value.trim();
  }
  function mode(useFile) {
    upload = useFile;
    el('text').hidden = upload;
    el('file').hidden = !upload;
    el('paste').setAttribute('aria-pressed', !upload);
    el('upload').setAttribute('aria-pressed', upload);
    el('invalid').textContent = '';
    ready();
  }
  function choose(input) {
    file = undefined;
    const invalid = el('invalid');
    invalid.textContent = '';
    if (input) {
      if (!/\.(pdf|docx|txt)$/i.test(input.name))
        invalid.textContent = 'Seleccione un PDF con texto, un DOCX o un TXT.';
      else if (!input.size || input.size > 10 * 1024 * 1024) invalid.textContent = errors.INVALID_SIZE;
      else file = input;
    }
    el('filename').textContent = file?.name || 'Arrastre su archivo aquí';
    el('size').textContent = file
      ? Math.ceil(file.size / 1024) + ' KiB'
      : 'PDF con texto, DOCX o TXT · Hasta 10 MiB';
    el('choose').textContent = file ? 'Cambiar archivo' : 'Seleccionar archivo';
    el('remove').hidden = !file;
    el('input').value = '';
    ready();
  }
  el('paste').onclick = () => mode(false);
  el('upload').onclick = () => mode(true);
  el('choose').onclick = () => el('input').click();
  el('input').onchange = (e) => choose(e.target.files[0]);
  el('remove').onclick = () => choose(null);
  el('drop').ondragover = (e) => {
    e.preventDefault();
    el('drop').classList.add('active');
  };
  el('drop').ondragleave = () => el('drop').classList.remove('active');
  el('drop').ondrop = (e) => {
    e.preventDefault();
    el('drop').classList.remove('active');
    choose(e.dataTransfer.files[0]);
  };
  el('reset').onclick = () => {
    if (example) history.replaceState(null, '', '#veritas');
    draft(undefined, hasPapers);
    el('draft').focus();
    notify('Ejemplo restablecido.');
  };
  el('draft').oninput = ready;
  el('reuse').onchange = ready;
  ready();
  el('review').onclick = () => {
    const reuse = el('reuse').checked;
    const source = upload ? file : new Blob([el('draft').value], { type: 'text/plain' });
    const format = upload ? file.name.split('.').at(-1).toLowerCase() : 'txt';
    confirmAction(
      'Autorizar la revisión',
      `<p><b>${upload ? escape(file.name) : 'Texto del borrador'}</b> · ${Math.ceil(source.size / 1024)} KiB</p>
        <p>VeritasAcademia buscará las referencias en el catálogo local. El borrador se libera al terminar y el informe queda en esta sesión.</p>
        ${reuse ? hint('Autoriza el uso de una auditoría ficticia de RefCheck. Solo se revisará la referencia que ya verificó.', 'warning') : ''}
        <p>Confirme que tiene permiso para revisar este documento.</p>`,
      'Autorizar y revisar',
      async () => 'review/' + (await request('/review/' + format, source, key, reuse)).data.operationId,
    );
  };
}

const notices = {
  corrected: 'Corrección',
  retracted: 'Retiro',
  none_reported: 'Sin aviso',
  unknown: 'Estado desconocido',
};
const matches = {
  matched: 'Coincidencia',
  ambiguous: 'Varias candidatas',
  not_found: 'Sin resultados',
  unavailable: 'Consulta no disponible',
};
const publications = {
  journal: 'Revista',
  conference: 'Congreso',
  preprint: 'Prepublicación',
  other: 'Otro tipo',
  unknown: 'Tipo desconocido',
};
function sourceDetails(finding) {
  const paper = papers.find((item) => finding.recordUrl === 'https://doi.org/' + item.doi);
  const label = paper ? 'Crossref' : escape(finding.source) + ' de ejemplo';
  const score =
    finding.score === null
      ? ''
      : `<br>${publications[finding.publication]} · ${finding.score}/100 por tipo de publicación`;
  const details = `<p class="caption">${label} · ${short(finding.checkedAt)}${score}</p>`;
  if (!paper) return details;
  const notice = paper.type === 'correction' ? 'corrección' : 'retiro';
  return (
    details +
    `<a class="text source-link" rel="noopener noreferrer" target="_blank"
    href="https://journals.plos.org/plosone/article?id=${paper.notice}">Ver aviso de ${notice} en PLOS ONE<span class="sr-only"> (abre otra pestaña)</span>${icon('forward')}</a>`
  );
}
function report({ data, meta, refCheck }) {
  const { findings, claims, operationId } = data;
  const support = meta.warnings.find((w) => w.startsWith('Respaldo sin determinar'));
  const canCite = findings.some((finding) => finding.match === 'matched');
  const hasPapers = findings.some((f) => papers.some((p) => f.recordUrl === 'https://doi.org/' + p.doi));
  const source = refCheck
    ? 'Auditoría ficticia de RefCheck'
    : hasPapers
      ? 'Copia local de Crossref del ' + captured
      : 'Catálogo ficticio · Sin consultas externas';
  main.innerHTML =
    heading(
      'Informe de revisión',
      meta.completeness === 'partial' ? 'Revisión parcial · ' + source : source,
      `<a class="text" href="#veritas/new">${icon('plus')}Nueva revisión</a>`,
    ) +
    `<div class="columns report">
      <section class="panel fields">
        <h2>${icon('book')}Referencias <span class="count">${findings.length}</span></h2>
        ${findings
          .map(
            (finding, i) => `<article>
          <div class="tags"><span class="badge ${finding.match === 'matched' ? '' : 'neutral'}">${matches[finding.match]}</span>
          ${finding.match === 'matched' ? `<span class="badge ${finding.notice === 'retracted' ? 'red' : 'amber'}">${notices[finding.notice]}</span>` : ''}</div>
          <h3>${i + 1}. ${escape(finding.citation)}</h3>
          ${sourceDetails(finding)}
          ${finding.alternatives
            .map(
              (study) =>
                `<p class="comparison"><strong>Para comparar · ${escape(study.title)}</strong>${escape(study.reason)}</p>`,
            )
            .join('')}
        </article>`,
          )
          .join('')}
        ${!findings.length ? '<p>No se encontraron referencias con datos suficientes para comparar.</p>' : ''}
        ${meta.warnings
          .filter((w) => w !== support)
          .map((w) => hint(w))
          .join('')}
      </section>
      <div class="stack">
        <section class="panel fields">
          <h2>${icon('target')}Afirmaciones <span class="count">${claims.length}</span></h2>
          ${
            claims.length
              ? `<ol class="claims">${claims.map((c) => `<li>${escape(c)}</li>`).join('')}</ol>
            ${hint(support ?? 'Respaldo sin determinar.', 'warning')}`
              : '<p>No se identificaron afirmaciones con citas.</p>'
          }
        </section>
        <section class="panel fields">
          <h2>${icon('download')}Descargas</h2>
          <div class="buttons downloads"><button class="primary" data-format="report">Informe (.txt)</button>
            ${canCite ? '<button data-format="apa7">APA 7</button><button data-format="ieee">IEEE</button>' : ''}</div>
          <p class="caption" id="omissions">${
            canCite
              ? 'APA 7 ordena por autor, año y título. IEEE sigue el orden de aparición. Se indican las omisiones y los duplicados.'
              : 'Puede descargar el informe. Para generar una bibliografía se necesita al menos una referencia con coincidencia única.'
          }</p>
        </section>
      </div>
    </div>`;
  for (const button of main.querySelectorAll('[data-format]')) {
    button.onclick = () =>
      download('/review/' + operationId + '/' + button.dataset.format, button, hasPapers);
  }
}
async function status(id, page) {
  const refresh = el('refresh');
  const restoreFocus = refresh && document.activeElement === refresh;
  if (refresh) refresh.disabled = true;
  try {
    const result = await request('/review/' + id);
    if (screen !== page) return;
    const { status: state, error } = result.data;
    if (state === 'succeeded') return report(result);
    const failed = state === 'failed';
    main.innerHTML = `<section class="panel progress">
      <div class="emblem ${failed ? '' : 'running'}">${icon(failed ? 'info' : 'time')}</div>
      <h1>${failed ? 'No se completó la revisión' : jobStatus[state]}</h1>
      <p role="status">${
        failed
          ? errors[error?.code] || 'Revise el documento e inicie una nueva revisión.'
          : 'Puede seguir trabajando y volver desde el historial. El estado se actualiza cada cinco segundos.'
      }</p>
      ${
        failed
          ? '<p>Para volver a intentarlo, pegue el texto o seleccione el archivo y autorice otra revisión.</p><a class="button primary" href="#veritas/new">Ingresar borrador</a>'
          : '<button id="refresh">Consultar estado</button>'
      }
      </section>`;
    if (!failed) {
      timer = setTimeout(() => status(id, page), 5000);
      el('refresh').onclick = () => {
        clearTimeout(timer);
        status(id, page);
      };
    }
  } catch (error) {
    if (screen === page) failure(error);
  } finally {
    if (restoreFocus && screen === page && document.activeElement === document.body)
      (el('refresh') || main).focus();
  }
}
function failure(error) {
  main.innerHTML = `<section class="panel progress">${icon('lock')}<h1>Acceso no disponible</h1><p role="alert">${escape(error.message)}</p>
    <button id="retry">Volver a consultar</button></section>`;
  el('retry').onclick = () => location.reload();
}
async function render() {
  const page = ++screen;
  clearTimeout(timer);
  clearTimeout(notification);
  el('toast').textContent = '';
  dialog.close();
  let [view, id] = location.hash.slice(1).split('/');
  if (!['plan', 'edit', 'review', 'veritas'].includes(view)) view = 'chrono';
  const veritas = view === 'review' || view === 'veritas';
  document.title = 'AURA · ' + (veritas ? 'VeritasAcademia' : 'ChronoStudy');
  for (const link of document.querySelectorAll('nav a')) {
    if (link.id === (veritas ? 'veritas' : 'chrono')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  main.innerHTML = '<p role="status">Cargando…</p>';
  if (page > 1) main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  try {
    if (view === 'chrono') return edit(null, page);
    if (view === 'veritas') {
      const hasPapers = (await request('/health')).snapshot === captured;
      if (screen !== page) return;
      if (id === 'publicaciones' && !hasPapers)
        throw new Error('Este caso necesita la última versión de la demostración local.');
      return draft(id, hasPapers);
    }
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('El enlace no es válido.');
    if (view === 'review') return status(id, page);
    const result = await request('/plan/' + id);
    if (screen !== page) return;
    if (view === 'edit') edit(result, page);
    else savedPlan(result);
  } catch (error) {
    if (screen === page) failure(error);
  }
}
window.addEventListener('hashchange', render);
render();
