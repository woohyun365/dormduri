import type { Route } from 'next';
import Link from 'next/link';
import type { MouseEventHandler } from 'react';
import { BrandLogo } from '../brand';
import { frameCopy } from '../model/frameCopy';

// The service logo at the top of the auth and account frames, a link home. Home depends on the reader, so each frame
// names it: the landing before login, the arrival screen (AUTH_ARRIVAL_PATH, @/screens/auth) for a signed-in member.
export function HomeLink({
  href,
  className = '',
  onClick,
}: {
  href: Route;
  className?: string;
  /** Runs before the link is followed; `preventDefault` keeps the page (a flow that asks before leaving). */
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label={frameCopy.home}
      className={`rounded-control focus-visible:focus-ring ${className}`}
    >
      <BrandLogo />
    </Link>
  );
}
