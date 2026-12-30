import { WordsBar } from '@/screens/ui/feedback/Skeleton';

export type FactRow = {
  readonly name: string;
  readonly fact: string;
  /** Not known yet: bars keep the place of its words. */
  readonly blank?: boolean;
};

// What happens to each thing, its name on the left and what is done with it on the right from lg, one over the other on a
// narrower screen, with no box around them: the facts of leaving the service (Owner 2026-12-28) and of asking for it under
// a restriction (Owner 2026-12-30).
export function FactRows({ rows }: { rows: readonly FactRow[] }) {
  return (
    <dl className="flex flex-col gap-4.5 text-body break-keep">
      {rows.map(({ name, fact, blank = false }) => (
        <div
          key={name}
          aria-hidden={blank ? 'true' : undefined}
          className="flex flex-col gap-1 lg:flex-row lg:gap-6"
        >
          <dt className="font-bold lg:w-47.5 lg:shrink-0">
            {blank ? <WordsBar of={name} /> : name}
          </dt>
          <dd className="text-fg-muted">{blank ? <WordsBar of={fact} /> : fact}</dd>
        </div>
      ))}
    </dl>
  );
}
