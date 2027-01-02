import { CONVERSATION_COPY } from '../constants/copy';
import { getStepLabel, type LiveStep } from '../utils/live-turn';
import { LoadingState } from './LoadingState';

/** What AURA looked up to answer and, while `isWorking`, what it is doing right now. */
export function AssistantActivity({ steps, isWorking }: { steps: LiveStep[]; isWorking: boolean }) {
  const runningStep = steps.find((step) => step.status === 'running');
  const finishedSteps = steps.filter((step) => step !== runningStep);

  return (
    <>
      {finishedSteps.length > 0 ? (
        <ul className="activity-steps">
          {finishedSteps.map((step, index) => (
            <li key={`${step.name}-${index}`} className={`activity-step-${step.status}`}>
              {getStepLabel(step)}
            </li>
          ))}
        </ul>
      ) : null}
      {isWorking ? (
        <LoadingState
          message={runningStep ? `${getStepLabel(runningStep)}…` : CONVERSATION_COPY.SENDING}
        />
      ) : null}
    </>
  );
}
