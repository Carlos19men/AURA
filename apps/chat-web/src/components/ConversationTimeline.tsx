import { useEffect, useRef, useState } from 'react';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { MessageList } from './MessageList';

const SCROLL_EDGE_THRESHOLD = 48;

/** Keeps history scrollable without moving the composer or interrupting history reading. */
export function ConversationTimeline({
  messages,
  isSending,
  pendingMessage,
}: {
  messages: ConversationMessage[];
  isSending: boolean;
  pendingMessage?: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateScrollState = (): void => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const nearBottom =
      viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= SCROLL_EDGE_THRESHOLD;
    followLatestRef.current = nearBottom;
    setCanScrollUp(viewport.scrollTop > SCROLL_EDGE_THRESHOLD);
    setCanScrollDown(!nearBottom);
  };

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (followLatestRef.current) viewport.scrollTop = viewport.scrollHeight;
    updateScrollState();
  }, [messages, isSending]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (followLatestRef.current) viewport.scrollTop = viewport.scrollHeight;
      updateScrollState();
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  const scrollToEdge = (toLatest: boolean): void => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollTop = toLatest ? viewport.scrollHeight : 0;
    updateScrollState();
    viewport.focus({ preventScroll: true });
  };

  return (
    <div className="conversation-timeline">
      <div
        className="conversation-scroll"
        ref={viewportRef}
        onScroll={updateScrollState}
        role="region"
        aria-label={CONVERSATION_COPY.MESSAGE_LIST_LABEL}
        tabIndex={0}
      >
        <MessageList messages={messages} />
        {isSending && pendingMessage ? (
          <div className="pending-message" aria-label={`${CONVERSATION_COPY.AUTHOR_USER}: ${pendingMessage}`}>
            <span className="message-author">{CONVERSATION_COPY.AUTHOR_USER}</span>
            <p className="message-content">{pendingMessage}</p>
          </div>
        ) : null}
        {isSending ? (
          <div className="assistant-processing" role="status" aria-live="polite" aria-atomic="true">
            <span className="processing-dots" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span>{CONVERSATION_COPY.SENDING}</span>
          </div>
        ) : null}
      </div>
      <div className="conversation-scroll-actions">
        {canScrollUp ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => scrollToEdge(false)}
            aria-label={CONVERSATION_COPY.SCROLL_TO_START}
            title={CONVERSATION_COPY.SCROLL_TO_START}
          >
            <span aria-hidden="true">↑</span>
          </button>
        ) : null}
        {canScrollDown ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => scrollToEdge(true)}
            aria-label={CONVERSATION_COPY.SCROLL_TO_LATEST}
            title={CONVERSATION_COPY.SCROLL_TO_LATEST}
          >
            <span aria-hidden="true">↓</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
