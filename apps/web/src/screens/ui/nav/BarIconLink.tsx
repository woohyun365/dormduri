import type { Route } from 'next';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';

// An icon link in the service bar (notifications, the help center). Its name is hidden text, the label and, with a
// count, the number of unread items in words; the badge shows only that number and stays out of the name (a badge
// counts unread items, not a mark that something happened). On its own page the link is marked as the current page
// and filled in the brand's weak color, as the menu marks it.
export function BarIconLink({
  href,
  label,
  icon: Icon,
  count = 0,
  countLabel,
  current = false,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  /** The name of the count read with the label, e.g. '안 읽은 알림 3개'. */
  countLabel?: (count: number) => string;
  current?: boolean;
}) {
  return (
    <Link
      href={href as Route}
      aria-current={current ? 'page' : undefined}
      className={`relative inline-flex size-target-primary items-center justify-center rounded-control hover:bg-brand-weak focus-visible:focus-ring ${current ? 'bg-brand-weak text-fg-brand' : 'text-fg-neutral'}`}
    >
      <Icon aria-hidden="true" className="size-5" />
      <span className="sr-only">
        {label}
        {count > 0 && countLabel ? `, ${countLabel(count)}` : ''}
      </span>
      {count > 0 ? (
        <span
          aria-hidden="true"
          className="absolute top-1 right-0.5 min-w-4.5 rounded-full bg-brand-solid px-1 text-center text-label leading-4.5 font-medium text-fg-on-brand"
        >
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  );
}
