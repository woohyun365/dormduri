import type { ComponentType } from 'react';

export type BarIconProps = {
  label: string;
  icon: ComponentType<{ 'aria-hidden'?: 'true'; className?: string }>;
  count?: number;
  /** The name of the count read with the label, e.g. '안 읽은 알림 3개'. */
  countLabel?: (count: number) => string;
  /** `shell`: larger, with a red count, in the bar over the service's tabs (screens/ui/shell). */
  look?: 'bar' | 'shell';
};

/** The look of an icon in the service bar, a link or a button; `marked` on its own page and while its window is open. */
export const barIcon = (marked: boolean) =>
  `relative inline-flex size-target-primary items-center justify-center rounded-control hover:bg-brand-weak focus-visible:focus-ring ${marked ? 'bg-brand-weak text-fg-brand' : 'text-fg-neutral'}`;

/** The most the badge counts to: a longer number would cover the icon (Owner 2027-01-01). */
export const MOST = 9;

export const shownCount = (count: number) => (count > MOST ? `${MOST}+` : `${count}`);

// The icon with its name in hidden text: the label and, with a count, the number of unread items in words. The badge
// shows only that number, up to `9+`, and stays out of the name, which has the whole count (a badge counts unread items,
// not a mark that something happened). `9+` is wider, so it stands a little further to the right and leaves the icon in sight.
export function BarIcon({ label, icon: Icon, count = 0, countLabel, look = 'bar' }: BarIconProps) {
  const shell = look === 'shell';
  return (
    <>
      <Icon aria-hidden="true" className={shell ? 'size-6.5' : 'size-5'} />
      <span className="sr-only">
        {label}
        {count > 0 && countLabel ? `, ${countLabel(count)}` : ''}
      </span>
      {count > 0 ? (
        <span
          aria-hidden="true"
          className={
            shell
              ? `absolute shell-count ${count > MOST ? 'top-0 left-6.5' : 'top-0.75 left-5.75'}`
              : `absolute top-1 min-w-4.5 rounded-full bg-brand-solid px-1 text-center bar-count leading-4.5 font-medium text-fg-on-brand ${count > MOST ? '-right-0.5' : 'right-0.5'}`
          }
        >
          {shownCount(count)}
        </span>
      ) : null}
    </>
  );
}
