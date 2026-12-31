import type { ReactNode } from 'react';
import { motionCopy } from '@/screens/ui/model/motionCopy';

// The stop for what moves by itself (WCAG 2.2.2), one switch for the whole page. An icon only. Under reduced motion
// nothing moves, so it is invisible but keeps its room, and the page lays out the same in both settings.
export function PauseButton({
  paused,
  onToggle,
  className = '',
  children,
}: {
  paused: boolean;
  onToggle: () => void;
  className?: string;
  /** More of its name, for screen readers. */
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-stroke-subtle bg-layer-floating depth-card transition-colors hover:border-brand-solid hover:bg-brand-solid hover:text-fg-on-brand focus-visible:focus-ring motion-reduce:invisible ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current">
        {paused ? <path d="M4 2.5v11l9.5-5.5z" /> : <path d="M3.5 2h3v12h-3zM9.5 2h3v12h-3z" />}
      </svg>
      <span className="sr-only">
        {paused ? motionCopy.play : motionCopy.pause}
        {children}
      </span>
    </button>
  );
}
