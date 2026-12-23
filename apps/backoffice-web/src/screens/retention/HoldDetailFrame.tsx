import type { ReactNode, Ref } from 'react';

/** The frame both details of 보존 목록 share: a head with its state, the facts in two columns, then what can be done. */
export function HoldDetailFrame({
  eyebrow,
  title,
  badges,
  rows,
  actions,
  headingRef,
}: {
  readonly eyebrow: string;
  readonly title: string;
  readonly badges: ReactNode;
  readonly rows: readonly (readonly [string, ReactNode])[];
  readonly actions: ReactNode;
  readonly headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <section
      aria-labelledby="retention-hold-heading"
      className="flex min-w-0 flex-col rounded-card border border-stroke-subtle bg-layer-default"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stroke-subtle px-card py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption text-fg-muted">{eyebrow}</p>
          <h2
            ref={headingRef}
            id="retention-hold-heading"
            tabIndex={-1}
            className="rounded-control text-title-2 font-semibold text-fg-neutral focus-ring"
          >
            {title}
          </h2>
        </div>
        <div className="flex flex-col items-end gap-1">{badges}</div>
      </div>
      <dl className="grid gap-x-6 gap-y-3 px-card py-4 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption font-semibold text-fg-muted">{label}</dt>
            <dd className="text-body text-fg-neutral tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {actions ? (
        <div className="flex flex-col gap-3 rounded-b-card border-t border-stroke-subtle bg-layer-muted px-card py-4">
          {actions}
        </div>
      ) : null}
    </section>
  );
}
