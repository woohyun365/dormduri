import { Bar, Skeleton, WordsBar } from '@/screens/ui/feedback';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { BottomAction } from '@/screens/ui/frame';

/** The row of the value now while it is read. */
export function ValueSkeleton({ label }: { label: string }) {
  return (
    <Skeleton>
      <AuthValue look="row" label={<WordsBar of={label} />} value={<Bar className="w-32" />} />
    </Skeleton>
  );
}

const valueLine =
  'flex min-h-control items-center border-b-2 md:min-h-15 border-stroke-subtle text-title-2 font-semibold';

/** The value now where it cannot change or just did, at its field's place. */
export function StandingValue({ label, value }: { label: string; value: string }) {
  return (
    <dl>
      <dt className="sr-only">{label}</dt>
      <dd className={`${valueLine} break-all`}>{value}</dd>
    </dl>
  );
}

// The place of a page's one-field form while the member is read: whether the form or a line that it cannot change now
// comes is part of what is read.
export function FormSkeleton({ rules, submit }: { rules: readonly string[]; submit: string }) {
  return (
    <Skeleton className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <div className={valueLine}>
          <Bar className="w-32" />
        </div>
        <div className="text-body-sm">
          {rules.map((rule) => (
            <p key={rule}>
              <WordsBar of={rule} />
            </p>
          ))}
        </div>
      </div>
      <BottomAction>
        <div className="flex min-h-control items-center justify-center rounded-action border border-stroke-subtle text-body font-bold">
          <WordsBar of={submit} />
        </div>
      </BottomAction>
    </Skeleton>
  );
}
