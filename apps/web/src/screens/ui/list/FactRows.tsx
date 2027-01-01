export type FactRow = {
  readonly name: string;
  readonly fact: string;
};

// What happens to each thing, its name on the left and what is done with it on the right from lg, one over the other on a
// narrower screen or where enlarged text leaves no room for both, with no box around them: the facts of leaving the
// service (Owner 2026-12-28) and of asking for it under a restriction (Owner 2026-12-30).
export function FactRows({ rows }: { rows: readonly FactRow[] }) {
  return (
    <dl className="@container flex flex-col gap-4.5 text-body break-keep">
      {rows.map(({ name, fact }) => (
        <div
          key={name}
          className="flex flex-col gap-1 lg:flex-row lg:gap-6 lg:cramped:flex-col lg:cramped:gap-1"
        >
          <dt className="font-bold lg:w-47.5 lg:shrink-0 lg:cramped:w-auto">{name}</dt>
          <dd className="text-fg-muted">{fact}</dd>
        </div>
      ))}
    </dl>
  );
}
