import type { Route } from 'next';
import Link from 'next/link';
import type { MouseEventHandler } from 'react';
import { BrandLogo, type BrandLogoTone } from '../brand';
import { frameCopy } from '../model/frameCopy';

// The service logo at the top of the auth and account frames, a link home. Home depends on the reader, so each frame
// names it: the landing before login, the arrival screen (AUTH_ARRIVAL_PATH, @/screens/auth) for a signed-in member.
// The landing opens as a document of its own, by a plain link: kept in the router's memory, it would come back on the
// browser's forward after a login without the request Proxy sends to the arrival screen.
export function HomeLink({
  href,
  className = '',
  tone,
  onClick,
}: {
  href: Route;
  className?: string;
  tone?: BrandLogoTone;
  /** Runs before the link is followed; `preventDefault` keeps the page (a flow that asks before leaving). */
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  const link = {
    href,
    onClick,
    'aria-label': frameCopy.home,
    className: `rounded-control focus-visible:focus-ring ${className}`,
  };
  if (href === '/') {
    return (
      <a {...link}>
        <BrandLogo tone={tone} />
      </a>
    );
  }
  return (
    <Link {...link}>
      <BrandLogo tone={tone} />
    </Link>
  );
}
