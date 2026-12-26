import type { Route } from 'next';
import { ChevronRight } from 'lucide-react';
import { Fragment } from 'react';
import { UpLink } from '../controls/UpLink';
import { activityCopy } from '../model/activityCopy';

/** One page above this one. */
export type Crumb = { readonly href: Route; readonly label: string };

// The pages above this one over its title, the nearest last and each followed by a mark, as the title itself is where
// they lead ('설정 › 서비스 정보 ›', Owner 2026-12-26). One line at every width: it holds page names only, never a
// title a member wrote.
export function PageTrail({ trail }: { trail: readonly Crumb[] }) {
  return (
    <nav
      aria-label={activityCopy.trail}
      className="-mt-3 -mb-5 flex items-center text-body-sm whitespace-nowrap text-fg-muted"
    >
      {trail.map(({ href, label }, at) => (
        <Fragment key={href}>
          <UpLink
            href={href}
            between={trail.slice(at + 1).map((crumb) => crumb.href)}
            className="inline-flex min-h-target-primary items-center rounded-control underline-offset-4 hover:text-fg-neutral hover:underline focus-visible:focus-ring"
          >
            {label}
          </UpLink>
          <ChevronRight aria-hidden="true" className="mx-1 size-3.5 shrink-0" />
        </Fragment>
      ))}
    </nav>
  );
}
