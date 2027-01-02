import { ChatMessageRole, NotesAnswerStatus } from '../api/chat-api.types';
import type { ConversationMessage, MessageCitation } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { useAcademicLabels } from '../hooks/useAcademicLabels';
import type { LiveTurn } from '../utils/live-turn';
import { AssistantActivity } from './AssistantActivity';
import { MessageMarkdown } from './MessageMarkdown';

/** Locators such as "block:3" are internal positions, useless to the student. */
const INTERNAL_LOCATOR = /^block:/i;

const MESSAGE_ITEM_CLASS: Record<ChatMessageRole, string> = {
  [ChatMessageRole.USER]: 'message-item message-item-user',
  [ChatMessageRole.ASSISTANT]: 'message-item message-item-assistant',
  [ChatMessageRole.SYSTEM]: 'message-item message-item-assistant',
  [ChatMessageRole.TOOL]: 'message-item message-item-assistant',
};

const MESSAGE_AUTHOR_LABEL: Record<ChatMessageRole, string> = {
  [ChatMessageRole.USER]: CONVERSATION_COPY.AUTHOR_USER,
  [ChatMessageRole.ASSISTANT]: CONVERSATION_COPY.AUTHOR_ASSISTANT,
  [ChatMessageRole.SYSTEM]: CONVERSATION_COPY.AUTHOR_SYSTEM,
  [ChatMessageRole.TOOL]: CONVERSATION_COPY.AUTHOR_SYSTEM,
};

/** Avoids repetitions such as "Período: Período 2026-1". */
function withFieldLabel(field: string, value: string): string {
  return value.startsWith(field) ? value : `${field}: ${value}`;
}

function formatCitationMetadata(
  citation: MessageCitation,
  labels: ReadonlyMap<string, string>,
): string[] {
  const metadata: string[] = [];

  if (citation.locator && !INTERNAL_LOCATOR.test(citation.locator)) {
    metadata.push(`${CONVERSATION_COPY.CITATION_LOCATOR_LABEL}: ${citation.locator}`);
  }
  if (citation.subjectId) {
    const subject = labels.get(citation.subjectId) ?? citation.subjectId;
    metadata.push(withFieldLabel(CONVERSATION_COPY.CITATION_SUBJECT_LABEL, subject));
  }
  if (citation.periodId) {
    const period = labels.get(citation.periodId) ?? citation.periodId;
    metadata.push(withFieldLabel(CONVERSATION_COPY.CITATION_PERIOD_LABEL, period));
  }
  if (typeof citation.versionNumber === 'number') {
    metadata.push(`${CONVERSATION_COPY.CITATION_VERSION_LABEL}: v${citation.versionNumber}`);
  }
  if (citation.contributorName) {
    metadata.push(`${CONVERSATION_COPY.CITATION_CONTRIBUTOR_LABEL}: ${citation.contributorName}`);
  }

  return metadata;
}

function getCitationKey(citation: MessageCitation, index: number): string {
  return `${citation.materialId}-${citation.fragmentId ?? citation.blockId ?? index}`;
}

/** One card per document: reading a whole document yields one citation per paragraph. */
function groupByMaterial(citations: MessageCitation[]) {
  const groups = new Map<string, { citation: MessageCitation; count: number }>();
  for (const citation of citations) {
    const group = groups.get(citation.materialId);
    if (group) {
      group.count += 1;
    } else {
      groups.set(citation.materialId, { citation, count: 1 });
    }
  }
  return [...groups.values()];
}

/** Props for the {@link MessageList} component. */
export interface MessageListProps {
  messages: ConversationMessage[];
  /** Turn answered a moment ago, whose text may still be being written. */
  liveTurn?: LiveTurn | null;
  typedText?: string;
}

/** Renders persisted conversation messages styled by role, with safe Markdown for assistant responses. */
export function MessageList({ messages, liveTurn = null, typedText }: MessageListProps) {
  const labels = useAcademicLabels(messages.some((message) => message.citations?.length));

  if (messages.length === 0) {
    return <p className="helper-text">{CONVERSATION_COPY.EMPTY}</p>;
  }

  return (
    <ul className="message-list" aria-label={CONVERSATION_COPY.MESSAGE_LIST_LABEL}>
      {messages.map((message) => {
        const citations = Array.isArray(message.citations) ? message.citations : [];
        const limitations = Array.isArray(message.limitations)
          ? message.limitations.filter(
              (item): item is string => typeof item === 'string' && item.trim().length > 0,
            )
          : [];
        const isInsufficient = message.answerStatus === NotesAnswerStatus.INSUFFICIENT_EVIDENCE;
        const isAnsweredNotes = message.answerStatus === NotesAnswerStatus.ANSWERED;

        const sources = groupByMaterial(citations);
        const isUser = message.role === ChatMessageRole.USER;
        const isLive = liveTurn?.messageId === message.id;
        const steps = isLive ? liveTurn.steps : [];
        const content = isLive ? (typedText ?? message.content) : message.content;
        const isTyping = content.length < message.content.length;
        // The steps already say that the notes were read.
        const hasStatus = !isUser && (isInsufficient || (isAnsweredNotes && steps.length === 0));

        return (
          <li key={message.id} className={MESSAGE_ITEM_CLASS[message.role]}>
            {!isUser ? <div className="message-mark" aria-hidden="true" /> : null}
            <div className={isUser ? 'message-body-user' : 'message-body'}>
              <div className={hasStatus ? 'message-header' : 'visually-hidden'}>
                <span className="visually-hidden">{MESSAGE_AUTHOR_LABEL[message.role]}</span>
                {isInsufficient ? (
                  <span className="badge badge-warning">
                    {CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT}
                  </span>
                ) : null}
                {isAnsweredNotes ? (
                  <span className="helper-text">{CONVERSATION_COPY.ANSWER_STATUS_ANSWERED}</span>
                ) : null}
              </div>

              {isUser ? (
                <p className="message-content message-content-user">{message.content}</p>
              ) : (
                <>
                  <AssistantActivity steps={steps} isWorking={false} />
                  <div className={isTyping ? 'message-content is-typing' : 'message-content'}>
                    <MessageMarkdown content={content} />
                  </div>
                </>
              )}

              {!isTyping && sources.length > 0 ? (
                <details className="disclosure">
                  <summary>
                    {CONVERSATION_COPY.CITATIONS_HEADING} ({sources.length})
                  </summary>
                  <ul className="citation-list">
                    {sources.map(({ citation, count }, index) => {
                      const metadata = formatCitationMetadata(citation, labels);

                      return (
                        <li key={getCitationKey(citation, index)}>
                          <strong>{citation.title || CONVERSATION_COPY.CITATION_UNTITLED}</strong>
                          {metadata.length > 0 ? (
                            <p className="helper-text">{metadata.join(' · ')}</p>
                          ) : null}
                          {count > 1 ? (
                            <p className="helper-text">
                              {count} {CONVERSATION_COPY.CITATION_FRAGMENTS}
                            </p>
                          ) : null}
                          {citation.excerpt ? <blockquote>{citation.excerpt}</blockquote> : null}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ) : null}

              {!isTyping && limitations.length > 0 ? (
                <section className="notice" aria-label={CONVERSATION_COPY.LIMITATIONS_HEADING}>
                  <h3 className="field-label">{CONVERSATION_COPY.LIMITATIONS_HEADING}</h3>
                  {limitations.map((limitation, index) => (
                    <p key={`${message.id}-lim-${index}`}>{limitation}</p>
                  ))}
                </section>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
