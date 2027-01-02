import { AGENDA_PAGE_COPY } from '../constants/copy';
import { Bone, Skeleton } from './Skeleton';

const DAYS = [
  { weekday: 7, titles: [24, 18] },
  { weekday: 9, titles: [28] },
  { weekday: 6, titles: [21, 26] },
] as const;

/** Placeholder of the weekly agenda, built with the same pieces as the real one. */
export function AgendaSkeleton() {
  return (
    <Skeleton label={AGENDA_PAGE_COPY.LOADING}>
      <div className="agenda-days">
        {DAYS.map(({ weekday, titles }) => (
          <div key={weekday} className="agenda-day">
            <div className="agenda-day-heading">
              <span className="agenda-day-number">
                <Bone width={1.6} />
              </span>
              <span>
                <Bone width={weekday} />
              </span>
            </div>
            <ul className="agenda-list">
              {titles.map((title) => (
                <li key={title} className="agenda-item">
                  <span className="mark bone" />
                  <span className="agenda-time">
                    <Bone width={11} />
                  </span>
                  <div className="item-text">
                    <span className="item-title">
                      <Bone width={title} />
                    </span>
                    <span className="agenda-details">
                      <Bone width={30} />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
