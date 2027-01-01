import type { ReactNode } from 'react';

/** The one column every Legal page keeps under its header: 860px of text and the gutters (Owner 2026-12-28). */
export const legalColumn = 'mx-auto w-full max-w-225 flex-1 px-gutter';

// The legal screens' root: the light palette on a white page so the document reads like an A4 sheet
// (Owner 2026-11-16: no dark palette), in the font of the auth and service screens (Owner 2026-12-28; the routes' layouts
// load it).
export function LegalFrame({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-palette="light"
      className={`phone-fit wrap-break-word bg-layer-default font-auth text-fg-neutral ${className}`}
    >
      {children}
    </div>
  );
}
