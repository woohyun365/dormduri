import type { Route } from 'next';
import Link from 'next/link';
import { BarIcon, barIcon, type BarIconProps } from './BarIcon';

// An icon link in the service bar (the help center, the member's hub, the settings). On its own page it is marked as the
// current page and filled in the brand's weak color, as the menu marks it.
export function BarIconLink({
  href,
  current = false,
  ...icon
}: BarIconProps & { href: Route; current?: boolean }) {
  return (
    <Link href={href} aria-current={current ? 'page' : undefined} className={barIcon(current)}>
      <BarIcon {...icon} />
    </Link>
  );
}
