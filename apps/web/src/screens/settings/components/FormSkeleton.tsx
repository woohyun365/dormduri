import { Bar, Skeleton } from '@/screens/ui/feedback';

// The place of a page's one-field form while the member is read: whether the form or a line that it cannot change now
// comes is part of what is read, so the field's name waits with it.
export function FormSkeleton({ label, rule }: { label: string; rule: string }) {
  return (
    <Skeleton className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-body-sm font-medium">{label}</p>
        <div className="min-h-target-primary rounded-control border border-stroke-subtle bg-layer-default" />
      </div>
      <p className="text-body-sm text-fg-muted">{rule}</p>
      <div className="flex min-h-target-primary items-center justify-center rounded-control border border-stroke-subtle bg-layer-default">
        <Bar className="w-16" />
      </div>
    </Skeleton>
  );
}
