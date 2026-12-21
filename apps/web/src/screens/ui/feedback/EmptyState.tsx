import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

// A list with nothing in it yet (the shadcn Empty shape): an icon, one line of what is empty, a line of what
// will appear here, and an action when there is a next step.
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-stroke-neutral px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-layer-default">
        <Icon aria-hidden="true" className="size-6 text-fg-muted" />
      </span>
      <p className="text-body font-medium">{title}</p>
      {description ? <p className="max-w-80 text-body-sm text-fg-muted">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
