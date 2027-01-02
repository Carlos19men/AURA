import { LIMIT_COPY } from '../constants/copy';

/** Code sent by chat-api when a student repeats an action too often. */
export const RATE_LIMIT_CODE = 'RATE_LIMIT_EXCEEDED';

/** Returns the limit message when that is why the request failed, or the given one. */
export function getErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  return code === RATE_LIMIT_CODE ? LIMIT_COPY.REACHED : fallback;
}
