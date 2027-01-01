import type { Route } from 'next';
import { ChevronRight } from 'lucide-react';
import { UpLink } from '../controls/UpLink';
import { activityCopy } from '../model/activityCopy';

/** One page above this one. */
export type Crumb = { readonly href: Route; readonly label: string };

// The pages above this one over its title, the nearest last and each followed by a mark, as the title itself is where
// they lead ('설정 › 서비스 정보 ›', Owner 2026-12-26). It holds page names only, never a title a member wrote, so it
// is one line at every width; only where large text leaves no room does a name go under the one before it, with its mark.
// `close` is for a title that stays over what scrolls under it: lower rows, with nothing reaching past them.
export function PageTrail({ trail, close = false }: { trail: readonly Crumb[]; close?: boolean }) {
  return (
    <nav
      aria-label={activityCopy.trail}
      className={`${close ? '' : '-mt-3 -mb-5'} flex flex-wrap items-center text-body-sm whitespace-nowrap text-fg-quiet`}
    >
      {trail.map(({ href, label }, at) => (
        <span key={href} className="inline-flex items-center">
          <UpLink
            href={href}
            between={trail.slice(at + 1).map((crumb) => crumb.href)}
            className={`inline-flex ${close ? 'min-h-7.5 md:min-h-8' : 'min-h-target-primary'} items-center rounded-control underline-offset-4 hover:text-fg-neutral hover:underline focus-visible:focus-ring`}
          >
            {label}
          </UpLink>
          <ChevronRight aria-hidden="true" className="mx-1 size-4 shrink-0" />
        </span>
      ))}
    </nav>
  );
}
