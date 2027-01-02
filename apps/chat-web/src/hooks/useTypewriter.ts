import { useEffect, useState } from 'react';

const MIN_CHARACTERS_PER_FRAME = 2;
/** The further behind the text is, the faster it is written, so it never lags the answer. */
const FRAMES_TO_CATCH_UP = 18;

function prefersMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ?? false;
}

/** Writes `target` progressively, turning the large fragments of the model into fluid text. */
export function useTypewriter(target: string): string {
  const [length, setLength] = useState(target.length);
  const isComplete = length >= target.length;

  useEffect(() => {
    if (target.length === 0) {
      setLength(0);
      return undefined;
    }
    if (isComplete) {
      return undefined;
    }
    if (!prefersMotion()) {
      setLength(target.length);
      return undefined;
    }
    const pending = target.length - length;
    const step = Math.max(MIN_CHARACTERS_PER_FRAME, Math.ceil(pending / FRAMES_TO_CATCH_UP));
    const frame = requestAnimationFrame(() => setLength(length + step));
    return () => cancelAnimationFrame(frame);
  }, [target, length, isComplete]);

  return isComplete ? target : target.slice(0, length);
}
