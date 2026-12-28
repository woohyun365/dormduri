import Link from 'next/link';
import { activityCopy } from '../model/activityCopy';
import { servicePaths, type ServicePage } from '../model/servicePaths';
import { serviceRoute } from './serviceRoute';

const pages = ['support', 'inquiries', 'records'] as const satisfies readonly ServicePage[];

export type MenuPage = (typeof pages)[number];

export function isMenuPage(page: ServicePage): page is MenuPage {
  return (pages as readonly ServicePage[]).includes(page);
}

// The help center's menu beside its pages from lg (frame A): the help center, the member's inquiries and their reports and
// measures, with the page the member is on marked. These are its only pages (Owner 2026-12-28: one way in to each): the
// notifications open from the bell, the notices from the arrival screen and the blocks from the member's hub. Below lg it
// is not drawn, and the help center's first rows are the way to the other two.
export function ActivityMenu({ current }: { current: MenuPage }) {
  return (
    <nav aria-label={activityCopy.menuName} className="flex flex-col gap-1">
      {pages.map((page) => {
        const here = page === current;
        return (
          <Link
            key={page}
            href={serviceRoute(servicePaths[page])}
            aria-current={here ? 'page' : undefined}
            className={`rounded-control px-3 py-2.5 text-body focus-visible:focus-ring ${
              here ? 'bg-layer-default font-medium text-fg-neutral' : 'text-fg-muted'
            }`}
          >
            {activityCopy[page]}
          </Link>
        );
      })}
    </nav>
  );
}
