import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Skeleton, Spot, WordsBar } from '../feedback/Skeleton';

// A notice box in the shadcn Alert shape: an icon, a title line, an optional second line.
// What to press stands outside the box, never in it (Owner 2026-12-22). It is a faint face without an edge or a halo (Owner
// 2026-12-29, instead of the bright edge of 2026-12-12). The tone is in the icon and, for danger, the title's color, never
// in color alone: each tone has its own icon (danger a circled mark, caution a triangle, positive a check, info an i).
// That something is done is told by the notice at the top of the window instead (feedback/DoneNotice.tsx).
export type CalloutTone = 'danger' | 'caution' | 'positive' | 'info';

const look: Record<CalloutTone, { box: string; icon: LucideIcon; iconTone: string }> = {
  danger: { box: 'bg-danger-weak', icon: CircleAlert, iconTone: 'text-fg-danger' },
  caution: {
    box: 'bg-caution-weak',
    icon: TriangleAlert,
    iconTone: 'text-fg-caution',
  },
  positive: {
    box: 'bg-positive-weak',
    icon: CircleCheck,
    iconTone: 'text-fg-positive',
  },
  info: {
    box: 'bg-control-fill',
    icon: Info,
    iconTone: 'text-fg-muted',
  },
};

// The edge shows only where forced colors take the faint face away.
const frame =
  'flex items-start gap-3 rounded-sheet px-4.5 py-4 text-left text-body-sm forced-colors:border';

/** The box while what it says is read, as large as with these words. */
export function CalloutSkeleton({ tone, title }: { tone: CalloutTone; title: string }) {
  return (
    <Skeleton className={`${frame} ${look[tone].box}`}>
      <Spot className="mt-px size-5" />
      <p className="min-w-0 font-semibold">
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
  // The lines start beside the icon even inside centered words.
  return (
    <div
      id={id}
      ref={focusRef}
      role={role}
      tabIndex={focusRef ? -1 : undefined}
      className={`${frame} focus:outline-none ${box}`}
    >
      <Icon aria-hidden="true" className={`mt-px size-5 shrink-0 ${iconTone}`} />
      <div className="flex min-w-0 flex-col gap-1">
        <p className={`font-semibold ${tone === 'danger' ? 'text-fg-danger' : ''}`}>{title}</p>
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
