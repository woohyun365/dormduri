import type { LucideIcon } from 'lucide-react';

export type BarIconProps = {
  label: string;
  icon: LucideIcon;
  count?: number;
  /** The name of the count read with the label, e.g. '안 읽은 알림 3개'. */
  countLabel?: (count: number) => string;
};

/** The look of an icon in the service bar, a link or a button; `marked` on its own page and while its window is open. */
export const barIcon = (marked: boolean) =>
  `relative inline-flex size-target-primary items-center justify-center rounded-control hover:bg-brand-weak focus-visible:focus-ring ${marked ? 'bg-brand-weak text-fg-brand' : 'text-fg-neutral'}`;

/** The most the badge counts to: a longer number would cover the icon (Owner 2027-01-01). */
const MOST = 9;

// The icon with its name in hidden text: the label and, with a count, the number of unread items in words. The badge
// shows only that number, up to `9+`, and stays out of the name, which has the whole count (a badge counts unread items,
// not a mark that something happened). `9+` is wider, so it stands a little further to the right and leaves the icon in sight.
export function BarIcon({ label, icon: Icon, count = 0, countLabel }: BarIconProps) {
  return (
    <>
      <Icon aria-hidden="true" className="size-5" />
      <span className="sr-only">
        {label}
        {count > 0 && countLabel ? `, ${countLabel(count)}` : ''}
      </span>
      {count > 0 ? (
        <span
          aria-hidden="true"
          className={`absolute top-1 min-w-4.5 rounded-full bg-brand-solid px-1 text-center bar-count leading-4.5 font-medium text-fg-on-brand ${count > MOST ? '-right-0.5' : 'right-0.5'}`}
        >
          {count > MOST ? `${MOST}+` : count}
        </span>
      ) : null}
    </>
  );
}
