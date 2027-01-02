import { AcademicResourceKind } from '../api/chat-api.types';
import { CONVERSATION_COPY } from './copy';

/** Name of each kind of campus resource. */
export const RESOURCE_KIND_LABELS: Record<AcademicResourceKind, string> = {
  [AcademicResourceKind.LABORATORY]: CONVERSATION_COPY.RESOURCES_KIND_LABORATORY,
  [AcademicResourceKind.LIBRARY]: CONVERSATION_COPY.RESOURCES_KIND_LIBRARY,
  [AcademicResourceKind.STUDY_ROOM]: CONVERSATION_COPY.RESOURCES_KIND_STUDY_ROOM,
};

/** Name of each ISO weekday. */
export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};
