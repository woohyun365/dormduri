import Link from 'next/link';
import { activityCopy } from '../model/activityCopy';
import { servicePaths, type ServicePage } from '../model/servicePaths';
import { serviceRoute } from './serviceRoute';

const pages = ['support', 'inquiries', 'records'] as const satisfies readonly ServicePage[];

export type MenuPage = (typeof pages)[number];

export function isMenuPage(page: ServicePage): page is MenuPage {
  return (pages as readonly ServicePage[]).includes(page);
}

// The help center's menu, three words over its pages (Owner 2026-12-28): the help center, the member's inquiries and their
// reports and measures, with the page the member is on marked. These are its only pages, as each has one way in: the
// notifications open from the bell, the notices from the arrival screen and the blocks from the member's hub.
export function ActivityMenu({ current }: { current: MenuPage }) {
  return (
    <nav aria-label={activityCopy.menuName} className="-mx-2.5 flex flex-wrap lg:-mx-4">
      {pages.map((page) => {
        const here = page === current;
        return (
          <Link
            key={page}
            href={serviceRoute(servicePaths[page])}
            aria-current={here ? 'page' : undefined}
            className={`inline-flex min-h-target-primary items-center rounded-control px-2.5 text-body-sm whitespace-nowrap lg:px-4 lg:text-body focus-visible:focus-ring ${
              here ? 'font-bold text-fg-neutral' : 'font-medium text-fg-quiet hover:text-fg-neutral'
            }`}
          >
            {activityCopy[page]}
          </Link>
        );
      })}
    </nav>
  );
}
