const ICON_PATHS = {
  agenda:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM16 3v4M8 3v4M3 10h18',
  attach: 'M12 16V4m0 0L7 9m5-5 5 5M5 20h14',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z',
  close: 'M18 6 6 18M6 6l12 12',
  edit: 'm4 20 1-4L16 5l3 3L8 19ZM14 7l3 3',
  files: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7m2 3a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17',
  logout: 'M15 17l5-5-5-5m5 5H9m0-8H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  microphone: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3',
  next: 'm9 6 6 6-6 6',
  notes: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M9 13h6M9 17h4',
  plus: 'M12 5v14M5 12h14',
  previous: 'm15 6-6 6 6 6',
  resources: 'M4 21V9l8-5 8 5v12M4 21h16M9 21v-6h6v6',
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm2 9-4-4',
  send: 'M12 19V5m-6 6 6-6 6 6',
  stop: 'M8 8h8v8H8Z',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
} as const;

const DEFAULT_ICON_SIZE = 18;
const ICON_STROKE_WIDTH = 1.6;

/** Names of the line icons available in the app. */
export type IconName = keyof typeof ICON_PATHS;

/** Decorative line icon; the surrounding control always carries the accessible name. */
export function Icon({ name, size = DEFAULT_ICON_SIZE }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
