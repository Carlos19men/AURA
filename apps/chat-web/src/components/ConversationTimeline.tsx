import { useEffect, useRef, useState } from 'react';
import { ChatMessageRole } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { useTypewriter } from '../hooks/useTypewriter';
import type { LiveTurn } from '../utils/live-turn';
import { AssistantActivity } from './AssistantActivity';
import { MessageList } from './MessageList';
import { MessageMarkdown } from './MessageMarkdown';

const SCROLL_EDGE_THRESHOLD = 48;

/** Keeps history scrollable without moving the composer or interrupting history reading. */
export function ConversationTimeline({
  messages,
  liveTurn = null,
}: {
  messages: ConversationMessage[];
  liveTurn?: LiveTurn | null;
}) {
  const answered = messages.find((message) => message.id === liveTurn?.messageId);
  const typedText = useTypewriter(answered?.content ?? liveTurn?.text ?? '');
  const pendingTurn = liveTurn && !answered ? liveTurn : null;
  const lastMessage = messages.at(-1);
  // Coming back to a chat that is still answering, the question is already in its history.
  const isQuestionListed =
    lastMessage?.role === ChatMessageRole.USER && lastMessage.content === pendingTurn?.content;
  const isAnswering = pendingTurn !== null;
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
    if (isAnswering) followLatestRef.current = true;
  }, [isAnswering]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (followLatestRef.current) viewport.scrollTop = viewport.scrollHeight;
    updateScrollState();
  }, [messages, liveTurn, typedText]);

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
        {messages.length > 0 ? (
          <MessageList messages={messages} liveTurn={liveTurn} typedText={typedText} />
        ) : null}
        {pendingTurn && !isQuestionListed ? (
          <div
            className="pending-message"
            aria-label={`${CONVERSATION_COPY.AUTHOR_USER}: ${pendingTurn.content}`}
          >
            <p className="message-content message-content-user">{pendingTurn.content}</p>
          </div>
        ) : null}
        {pendingTurn ? (
          <div className="live-answer message-item">
            <div className="message-mark" aria-hidden="true" />
            <div className="message-body">
              <AssistantActivity steps={pendingTurn.steps} isWorking={typedText.length === 0} />
              {typedText.length > 0 ? (
                <div className="message-content is-typing">
                  <MessageMarkdown content={typedText} />
                </div>
              ) : null}
            </div>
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
