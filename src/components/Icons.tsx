import type { ReactNode } from 'react';

export type IconName =
  | 'users'
  | 'bed'
  | 'ambulance'
  | 'enter'
  | 'calendar'
  | 'drop'
  | 'percent'
  | 'clock'
  | 'shield'
  | 'money'
  | 'flask'
  | 'file'
  | 'chart'
  | 'alert'
  | 'check'
  | 'building'
  | 'stethoscope'
  | 'baby'
  | 'scissors'
  | 'pill'
  | 'edit';

const PATH: Record<IconName, ReactNode> = {
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3 2.7-4.6 5.5-4.6s4.9 1.6 5.5 4.6" />
      <path d="M16 5.4a3 3 0 0 1 0 5.5M17.5 19c-.2-2-.9-3.4-2-4.3" />
    </>
  ),
  bed: (
    <>
      <path d="M3 18V7M3 12h18v6M21 18v-4M7 12V9h5v3M12 12V9h6v3" />
      <circle cx="6.5" cy="10" r="1.6" />
    </>
  ),
  ambulance: (
    <>
      <path d="M3 16V9h9v7M12 12h4l3 3v1h-2" />
      <circle cx="7" cy="17.5" r="1.7" />
      <circle cx="16.5" cy="17.5" r="1.7" />
      <path d="M7 4v4M5 6h4" />
    </>
  ),
  enter: (
    <>
      <path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h10" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  drop: <path d="M12 3.5c3.4 4.2 5.5 7 5.5 9.7A5.5 5.5 0 0 1 12 18.7a5.5 5.5 0 0 1-5.5-5.5C6.5 10.5 8.6 7.7 12 3.5Z" />,
  percent: (
    <>
      <path d="M6 18 18 6" />
      <circle cx="7.5" cy="7.5" r="2.2" />
      <circle cx="16.5" cy="16.5" r="2.2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 18.5 5.6v5c0 4.4-2.8 7.4-6.5 8.9-3.7-1.5-6.5-4.5-6.5-8.9v-5Z" />
      <path d="m9 11.8 2.1 2.1 4-4.2" />
    </>
  ),
  money: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M6.5 9.5h.01M17.5 14.5h.01" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3.5h6M10 3.5v5.2L5.6 17a2 2 0 0 0 1.8 3h9.2a2 2 0 0 0 1.8-3L14 8.7V3.5" />
      <path d="M8 13h8" />
    </>
  ),
  file: (
    <>
      <path d="M6 3.5h7l5 5v12H6Z" />
      <path d="M13 3.5v5h5M9 13h6M9 16.5h6" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V4M4 20h16" />
      <path d="M8 16v-5M12 16V7M16 16v-3" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.8 21 19H3Z" />
      <path d="M12 9v4.6M12 16.3h.01" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8 12 2.6 2.6L16 9.4" />
    </>
  ),
  building: (
    <>
      <path d="M4 20V4h9v16M13 9h7v11M4 20h17" />
      <path d="M7 8h3M7 12h3M7 16h3M16 12h1M16 16h1" />
    </>
  ),
  stethoscope: (
    <>
      <path d="M6 4v5a4 4 0 0 0 8 0V4" />
      <path d="M10 13v2a5 5 0 0 0 5 5h1" />
      <circle cx="18" cy="18" r="2.2" />
    </>
  ),
  baby: (
    <>
      <circle cx="12" cy="8" r="4.5" />
      <path d="M7.5 8h.01M16.5 8h.01M10 10.5c1.2.8 2.8.8 4 0" />
      <path d="M5 21c.8-3 3.5-4.6 7-4.6s6.2 1.6 7 4.6" />
    </>
  ),
  scissors: (
    <>
      <circle cx="7" cy="7" r="2.4" />
      <circle cx="7" cy="17" r="2.4" />
      <path d="M9 8.5 19 17M9 15.5 19 7" />
    </>
  ),
  pill: (
    <>
      <rect x="4" y="8.5" width="16" height="7" rx="3.5" transform="rotate(-35 12 12)" />
      <path d="M9.5 9.5l5 5" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17Z" />
      <path d="M13.5 6.5 17.5 10.5" />
    </>
  ),
};

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATH[name]}
    </svg>
  );
}
