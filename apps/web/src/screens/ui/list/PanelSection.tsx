import type { ReactNode } from 'react';

// A group of rows on one panel: its name over the panel, on the ground of the page. The rows are PlainRow with the size
// `panel`. A group whose panel says what it is itself leaves the name to a screen reader (`titleHidden`).
export function PanelSection({
  id,
  title,
  titleHidden = false,
  children,
}: {
  /** The title's, which names the section. */
  id: string;
  title: ReactNode;
  titleHidden?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2
        id={id}
        className={titleHidden ? 'sr-only' : 'mx-1 mb-2 text-body-sm font-semibold text-fg-quiet'}
      >
        {title}
      </h2>
      <div className="panel-surface px-5 py-1.5">{children}</div>
    </section>
  );
}
