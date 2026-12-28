import type { ReactNode } from 'react';

// A notice set apart from the running text by a thin line above and below it and a bold label, not by color alone
// (G-LU4); no box around it (Owner 2026-12-28: lines and space, not tinted boxes). The same block draws the body's
// callouts and the screen's own notices. Tones share one look: the label carries the difference (Owner 2026-11-16).
export function Notice({
  label,
  role,
  children,
  className = '',
}: {
  label: string;
  role?: 'note' | 'status';
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={role}
      className={`border-y border-stroke-subtle py-4 text-body-lg break-keep wrap-anywhere ${className}`}
    >
      <strong className="mr-2 font-bold text-fg-brand">{label}</strong>
      {children}
    </div>
  );
}
