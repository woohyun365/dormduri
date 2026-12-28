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

// The icon with its name in hidden text: the label and, with a count, the number of unread items in words. The badge
// shows only that number and stays out of the name (a badge counts unread items, not a mark that something happened).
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
          className="absolute top-1 right-0.5 min-w-4.5 rounded-full bg-brand-solid px-1 text-center text-label leading-4.5 font-medium text-fg-on-brand"
        >
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </>
  );
}
