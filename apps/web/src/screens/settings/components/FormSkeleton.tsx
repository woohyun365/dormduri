import { Bar, ButtonBar, Skeleton, WordsBar } from '@/screens/ui/feedback';
import { AuthValue } from '@/screens/ui/form/AuthValue';

/** The box of the value now while it is read. */
export function ValueSkeleton({ label }: { label: string }) {
  return (
    <Skeleton>
      <AuthValue label={<WordsBar of={label} />} value={<Bar className="w-32" />} />
    </Skeleton>
  );
}

// The place of a page's one-field form while the member is read: whether the form or a line that it cannot change now
// comes is part of what is read.
export function FormSkeleton({
  label,
  rule,
  submit,
}: {
  label: string;
  rule: string;
  submit: string;
}) {
  return (
    <Skeleton className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-body-sm font-medium">
          <WordsBar of={label} />
        </p>
        <div className="min-h-target-primary rounded-control border border-stroke-subtle bg-layer-default" />
      </div>
      <p className="text-body-sm">
        <WordsBar of={rule} />
      </p>
      <ButtonBar of={submit} />
    </Skeleton>
  );
}
