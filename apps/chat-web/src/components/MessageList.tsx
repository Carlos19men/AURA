import { ChatMessageRole, NotesAnswerStatus } from '../api/chat-api.types';
import type { ConversationMessage, MessageCitation } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { useAcademicLabels } from '../hooks/useAcademicLabels';
import { MessageMarkdown } from './MessageMarkdown';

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

  if (citation.locator) {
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
  if (citation.documentId) {
    metadata.push(`${CONVERSATION_COPY.CITATION_DOCUMENT_LABEL}: ${citation.documentId}`);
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
}

/** Renders persisted conversation messages styled by role, with safe Markdown for assistant responses. */
export function MessageList({ messages }: MessageListProps) {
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

        const isUser = message.role === ChatMessageRole.USER;

        return (
          <li key={message.id} className={MESSAGE_ITEM_CLASS[message.role]}>
            {!isUser ? <div className="message-orb" aria-hidden="true" /> : null}
            <div className={isUser ? 'message-body-user' : 'message-body'}>
              <div className={isUser ? 'visually-hidden' : 'message-header'}>
                <span className="message-author">{MESSAGE_AUTHOR_LABEL[message.role]}</span>
                {isInsufficient ? (
                  <span className="message-status-badge message-status-insufficient">
                    {CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT}
                  </span>
                ) : null}
                {isAnsweredNotes ? (
                  <span className="message-status-badge message-status-answered">
                    {CONVERSATION_COPY.ANSWER_STATUS_ANSWERED}
                  </span>
                ) : null}
              </div>

              {isUser ? (
                <p className="message-content message-content-user">{message.content}</p>
              ) : (
                <div className="message-content message-markdown">
                  <MessageMarkdown content={message.content} />
                </div>
              )}

              {citations.length > 0 ? (
                <section
                  className="message-citations"
                  aria-label={CONVERSATION_COPY.CITATIONS_HEADING}
                >
                  <h3 className="visually-hidden">{CONVERSATION_COPY.CITATIONS_HEADING}</h3>
                  <div className="source-chips">
                    {groupByMaterial(citations).map(({ citation, count }, index) => {
                      const metadata = formatCitationMetadata(citation, labels);
                      const label = citation.title || citation.materialId;

                      return (
                        <article
                          key={getCitationKey(citation, index)}
                          className="source-chip-wrapper"
                        >
                          <span className="source-chip" title={metadata.join(' · ') || label}>
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zm0 13a3 3 0 0 1 3-3h11" />
                            </svg>
                            <span>{label}</span>
                          </span>
                          {metadata.length > 0 ? (
                            <p className="citation-meta">{metadata.join(' · ')}</p>
                          ) : null}
                          {count > 1 ? (
                            <p className="citation-meta">
                              {count} {CONVERSATION_COPY.CITATION_FRAGMENTS}
                            </p>
                          ) : null}
                          {citation.excerpt ? (
                            <blockquote className="citation-excerpt">{citation.excerpt}</blockquote>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {limitations.length > 0 ? (
                <section
                  className="message-limitations"
                  aria-label={CONVERSATION_COPY.LIMITATIONS_HEADING}
                >
                  <h3 className="message-section-heading">
                    {CONVERSATION_COPY.LIMITATIONS_HEADING}
                  </h3>
                  {limitations.map((limitation, index) => (
                    <p key={`${message.id}-lim-${index}`} className="message-limitation-item">
                      {limitation}
                    </p>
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
