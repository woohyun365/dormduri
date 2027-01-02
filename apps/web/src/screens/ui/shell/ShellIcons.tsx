import type { ReactNode } from 'react';

type IconProps = { className?: string };

// The line icons of the shell, drawn for it in one weight and at one size (Owner 2027-01-01: the bell is an outline, as a
// filled one did not look like a control).
function LineIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M3 10.5 12 3l9 7.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M9.5 21v-6h5v6" />
    </LineIcon>
  );
}

/** The home of the page the member is on: the one icon whose door would close up in the brand's color as a line. */
export function HomeFilledIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.9 2.7a1.5 1.5 0 0 0-1.8 0L3.6 8.5A1.6 1.6 0 0 0 3 9.8V19a2.5 2.5 0 0 0 2.5 2.5h3.2V16a1.8 1.8 0 0 1 1.8-1.8h3a1.8 1.8 0 0 1 1.8 1.8v5.5h3.2A2.5 2.5 0 0 0 21 19V9.8c0-.5-.2-1-.6-1.3z" />
    </svg>
  );
}

export function FindIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20.5 20.5-4.5-4.5" />
    </LineIcon>
  );
}

export function TalksIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2.5 21.5z" />
    </LineIcon>
  );
}

/** Two people: the requests, the roommate settled on and the terms before. */
export function MatchesIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="9" cy="8" r="3.6" />
      <path d="M2.8 20c0-3.6 2.7-5.8 6.2-5.8s6.2 2.2 6.2 5.8" />
      <path d="M15.8 4.8a3.6 3.6 0 0 1 0 6.5" />
      <path d="M17.8 14.6c2.1.8 3.4 2.7 3.4 5.4" />
    </LineIcon>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M10.3 21a2 2 0 0 0 3.4 0" />
      <path d="M4.3 15.3c-.9 1-.2 2.2 1 2.2h13.4c1.2 0 1.9-1.3 1-2.2-1.3-1.4-2-2.9-2-6.8a5.7 5.7 0 0 0-11.4 0c0 3.9-.7 5.4-2 6.8z" />
    </LineIcon>
  );
}

export function HelpIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.3 9.3a2.8 2.8 0 0 1 5.45.9c0 1.8-2.75 2.3-2.75 4" />
      <path d="M12 17.2h.01" />
    </LineIcon>
  );
}
