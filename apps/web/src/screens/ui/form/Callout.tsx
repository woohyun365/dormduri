import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Skeleton, Spot, WordsBar } from '../feedback/Skeleton';

// A notice box in the shadcn Alert shape: an icon, a title line, an optional second line.
// What to press stands outside the box, never in it (Owner 2026-12-22). The tone is in the icon and, for danger, the title's color, never in color alone: each tone has its
// own icon (danger a circled mark, caution a triangle, positive a check, info an i).
// A caution or a success (positive) also has a bright edge with a faint halo of the same color, so it reads as
// a caution or as done at a glance (Owner 2026-12-12): the login state that could not be confirmed and the changed
// password show in this box at the same place above the form.
export type CalloutTone = 'danger' | 'caution' | 'positive' | 'info';

const look: Record<CalloutTone, { box: string; icon: LucideIcon; iconTone: string }> = {
  danger: { box: 'bg-danger-weak', icon: CircleAlert, iconTone: 'text-fg-danger' },
  caution: {
    box: 'border border-caution-stroke bg-caution-weak ring-3 ring-caution-stroke/20',
    icon: TriangleAlert,
    iconTone: 'text-fg-caution',
  },
  positive: {
    box: 'border border-positive-stroke bg-positive-weak ring-3 ring-positive-stroke/20',
    icon: CircleCheck,
    iconTone: 'text-fg-positive',
  },
  info: {
    box: 'border border-stroke-subtle bg-layer-default',
    icon: Info,
    iconTone: 'text-fg-muted',
  },
};

const frame = 'flex items-start gap-3 rounded-control px-4 py-3 text-left text-body-sm';

/** The box while what it says is read, as large as with these words. */
export function CalloutSkeleton({ tone, title }: { tone: CalloutTone; title: string }) {
  return (
    <Skeleton className={`${frame} ${look[tone].box}`}>
      <Spot className="mt-0.5 size-4" />
      <p className="min-w-0 font-medium">
        <WordsBar of={title} />
      </p>
    </Skeleton>
  );
}

export function Callout({
  tone,
  title,
  detail,
  role,
  id,
  focusRef,
}: {
  tone: CalloutTone;
  title: ReactNode;
  detail?: ReactNode;
  /** `alert` for a result the member has to act on now, `status` for one that can wait. */
  role?: 'alert' | 'status';
  id?: string;
  /** Lets the screen move focus to the box (the result of a submit); it stays out of the Tab order. */
  focusRef?: Ref<HTMLDivElement>;
}) {
  const { box, icon: Icon, iconTone } = look[tone];
  // The lines start beside the icon even inside a centered card (the picture card of the arrival screen).
  return (
    <div
      id={id}
      ref={focusRef}
      role={role}
      tabIndex={focusRef ? -1 : undefined}
      className={`${frame} focus:outline-none ${box}`}
    >
      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${iconTone}`} />
      <div className="flex min-w-0 flex-col gap-1">
        <p className={`font-medium ${tone === 'danger' ? 'text-fg-danger' : ''}`}>{title}</p>
        {detail ? <div>{detail}</div> : null}
      </div>
    </div>
  );
}

/** A form-level result the member has to act on (a failed login, a locked account, a failed load). */
export function FormMessage({
  children,
  detail,
  id,
  focusRef,
}: {
  children: ReactNode;
  detail?: ReactNode;
  id?: string;
  focusRef?: Ref<HTMLDivElement>;
}) {
  return (
    <Callout
      tone="danger"
      role="alert"
      id={id}
      focusRef={focusRef}
      title={children}
      detail={detail}
    />
  );
}
