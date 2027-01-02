import type { KeyboardEvent, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** One entry of a {@link Tabs} bar. */
export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: IconName;
}

/** Props for {@link Tabs}. */
export interface TabsProps<T extends string> {
  label: string;
  options: readonly TabOption<T>[];
  active: T;
  onChange: (next: T) => void;
  /** `section` switches the page section; `choice` picks between ways of doing one thing. */
  variant?: 'section' | 'choice';
}

const ARROW_STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

function getTabId(id: string): string {
  return `tab-${id}`;
}

function getPanelId(id: string): string {
  return `panel-${id}`;
}

/** Accessible tab bar with arrow-key navigation. */
export function Tabs<T extends string>({
  label,
  options,
  active,
  onChange,
  variant = 'section',
}: TabsProps<T>) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = ARROW_STEP[event.key];
    if (!step) {
      return;
    }
    event.preventDefault();
    const index = options.findIndex((option) => option.id === active);
    const next = options[(index + step + options.length) % options.length];
    onChange(next.id);
    document.getElementById(getTabId(next.id))?.focus();
  };

  return (
    <div
      className={`tabs tabs-${variant}`}
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      {options.map((option) => (
        <button
          key={option.id}
          id={getTabId(option.id)}
          type="button"
          role="tab"
          className="tab"
          aria-selected={option.id === active}
          aria-controls={getPanelId(option.id)}
          tabIndex={option.id === active ? 0 : -1}
          onClick={() => onChange(option.id)}
        >
          {option.icon ? <Icon name={option.icon} /> : null}
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Panel of a tab. It stays mounted while hidden, so drafts and status polling survive. */
export function TabPanel({
  id,
  active,
  children,
}: {
  id: string;
  active: string;
  children: ReactNode;
}) {
  return (
    <div
      id={getPanelId(id)}
      className="tab-panel"
      role="tabpanel"
      aria-labelledby={getTabId(id)}
      hidden={id !== active}
    >
      {children}
    </div>
  );
}
