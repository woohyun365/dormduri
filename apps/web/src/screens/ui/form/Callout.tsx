import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

// A notice box in the shadcn Alert shape (C-explore r4): an icon, a title line, an optional second line and
// action. The tone is in the icon and, for danger, the title's color, never in color alone: each tone has its
// own icon (danger a circled mark, caution a triangle, info an i).
export type CalloutTone = 'danger' | 'caution' | 'info';

const look: Record<CalloutTone, { box: string; icon: LucideIcon; iconTone: string }> = {
  danger: { box: 'bg-danger-weak', icon: CircleAlert, iconTone: 'text-fg-danger' },
  caution: { box: 'bg-caution-weak', icon: TriangleAlert, iconTone: 'text-fg-caution' },
  info: {
    box: 'border border-stroke-subtle bg-layer-default',
    icon: Info,
    iconTone: 'text-fg-muted',
  },
};

export function Callout({
  tone,
  title,
  detail,
  action,
  role,
  id,
}: {
  tone: CalloutTone;
  title: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  /** `alert` for a result the member has to act on now, `status` for one that can wait. */
  role?: 'alert' | 'status';
  id?: string;
}) {
  const { box, icon: Icon, iconTone } = look[tone];
  return (
    <div
      id={id}
      role={role}
      className={`flex items-start gap-3 rounded-control px-4 py-3 text-body-sm ${box}`}
    >
      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${iconTone}`} />
      <div className="flex min-w-0 flex-col gap-1">
        <p className={`font-medium ${tone === 'danger' ? 'text-fg-danger' : ''}`}>{title}</p>
        {detail ? <div>{detail}</div> : null}
        {action ? <div className="pt-1">{action}</div> : null}
      </div>
    </div>
  );
}

/** A form-level result the member has to act on (a failed login, a locked account, a failed load). */
export function FormMessage({
  children,
  detail,
  id,
}: {
  children: ReactNode;
  detail?: ReactNode;
  id?: string;
}) {
  return <Callout tone="danger" role="alert" id={id} title={children} detail={detail} />;
}
