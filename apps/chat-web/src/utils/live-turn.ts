import type { MessageProgressEvent } from '../api/chat-api.types';
import { ACTIVITY_COPY } from '../constants/copy';

/** One thing AURA looked up while answering. */
export interface LiveStep {
  name: string;
  status: 'running' | 'succeeded' | 'failed';
}

/** Question being answered right now, or just answered when `messageId` is set. */
export interface LiveTurn {
  content: string;
  steps: LiveStep[];
  text: string;
  messageId: string | null;
}

/** Starts following the answer to a question. */
export function createLiveTurn(content: string): LiveTurn {
  return { content, steps: [], text: '', messageId: null };
}

/** Applies one progress event. Text written before a lookup was only a draft, so it is dropped. */
export function applyProgress(turn: LiveTurn, event: MessageProgressEvent): LiveTurn {
  if (event.type === 'delta') {
    return { ...turn, text: turn.text + event.text };
  }
  if (event.type === 'thinking') {
    return { ...turn, text: '' };
  }
  const { name, status } = event;
  const isSameStep = turn.steps.at(-1)?.name === name;
  const previous = isSameStep ? turn.steps.slice(0, -1) : turn.steps;
  return { ...turn, text: '', steps: [...previous, { name, status }] };
}

/** Plain-language description of a step, by its state. */
export function getStepLabel({ name, status }: LiveStep): string {
  const label = ACTIVITY_COPY.STEPS[name] ?? ACTIVITY_COPY.STEP_DEFAULT;
  return status === 'failed'
    ? `${label.running}: ${ACTIVITY_COPY.STEP_FAILED}`
    : label[status === 'running' ? 'running' : 'done'];
}
