import { APP_COPY } from '../constants/copy';
import { Bone, Skeleton } from './Skeleton';

const TURNS = [
  { question: 20, answer: [62, 58, 40] },
  { question: 32, answer: [60, 66, 52, 26] },
] as const;

/** Placeholder of a chat history, built with the same pieces as the real one. */
export function ConversationSkeleton() {
  return (
    <div className="conversation-timeline">
      <div className="conversation-scroll">
        <Skeleton label={APP_COPY.LOADING_MESSAGES}>
          <ul className="message-list">
            {TURNS.map(({ question, answer }) => [
              <li key={question} className="message-item message-item-user">
                <div className="message-body-user">
                  <p className="message-content message-content-user">
                    <Bone width={question} />
                  </p>
                </div>
              </li>,
              <li key={`${question}-answer`} className="message-item message-item-assistant">
                <div className="message-mark" />
                <div className="message-body">
                  <p className="message-content">
                    {answer.map((width) => (
                      <span key={width} className="bone-line">
                        <Bone width={width} />
                      </span>
                    ))}
                  </p>
                </div>
              </li>,
            ])}
          </ul>
        </Skeleton>
      </div>
    </div>
  );
}
