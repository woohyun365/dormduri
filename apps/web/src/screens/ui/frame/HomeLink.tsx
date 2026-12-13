import Link from 'next/link';
import type { MouseEventHandler } from 'react';
import { BrandLogo } from '../brand';
import { frameCopy } from '../model/frameCopy';

// The service logo at the top of the auth and account frames, a link home.
export function HomeLink({
  className = '',
  onClick,
}: {
  className?: string;
  /** Runs before the link is followed; `preventDefault` keeps the page (a flow that asks before leaving). */
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <Link
      href="/"
      onClick={onClick}
      aria-label={frameCopy.home}
      className={`rounded-control focus-visible:focus-ring ${className}`}
    >
      <BrandLogo />
    </Link>
  );
}
