import type { ReactNode } from 'react';

/**
 * Bar standing for a text that is still loading. It lives inside the element that will hold
 * the text and takes its size from it, so nothing moves when the content arrives.
 */
export function Bone({ width }: { width: number }) {
  return <span className="bone" style={{ width: `${width}ch` }} />;
}

/** Announces a loading region and hides its placeholder markup from assistive technology. */
export function Skeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="skeleton" role="status">
      <span className="visually-hidden">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

const ROW_WIDTHS = [
  [30, 14],
  [22, 17],
  [26, 12],
  [34, 15],
] as const;

/** Placeholder of the plain lists: an optional leading mark, a title, and its details. */
export function SkeletonRows({
  label,
  count = 3,
  leading,
}: {
  label: string;
  count?: number;
  leading?: ReactNode;
}) {
  return (
    <Skeleton label={label}>
      <ul className="item-list">
        {ROW_WIDTHS.slice(0, count).map(([title, details]) => (
          <li key={title} className="item item-row">
            {leading}
            <div className="item-text">
              <span className="item-title">
                <Bone width={title} />
              </span>
              <span className="helper-text">
                <Bone width={details} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}
