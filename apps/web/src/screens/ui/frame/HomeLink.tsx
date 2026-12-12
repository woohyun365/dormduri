import Link from 'next/link';
import { BrandLogo } from '../brand';
import { frameCopy } from '../model/frameCopy';

// The service logo at the top of the auth and account frames, a link home.
export function HomeLink({ className = '' }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label={frameCopy.home}
      className={`rounded-control focus-visible:focus-ring ${className}`}
    >
      <BrandLogo />
    </Link>
  );
}
