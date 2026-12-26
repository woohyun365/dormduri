import Link from 'next/link';
import { activityCopy } from '../model/activityCopy';
import { servicePaths, type ServicePage } from '../model/servicePaths';
import { serviceRoute } from './serviceRoute';

export type MenuPage = Extract<
  ServicePage,
  'notifications' | 'notices' | 'support' | 'records' | 'blocks'
>;

// The pages the menu opens today. A page joins in the change that adds it, as the member's hub does with its rows
// (openMeRows), so no entry opens a page that is not there; a group without a page is not drawn.
const openPages: readonly MenuPage[] = ['notifications', 'notices', 'support', 'records', 'blocks'];

const groups = [
  { heading: activityCopy.heading, pages: ['notifications', 'notices', 'support'] },
  { heading: activityCopy.safetyHeading, pages: ['records', 'blocks'] },
] satisfies readonly { heading: string; pages: readonly MenuPage[] }[];
const openGroups = groups
  .map(({ heading, pages }) => ({
    heading,
    pages: pages.filter((page) => openPages.includes(page)),
  }))
  .filter(({ pages }) => pages.length > 0);

// Frame A's menu beside the page from lg: the open activity pages by their names in their groups, the page the member
// is on marked, and the unread notifications counted beside their name. Below lg the menu is not drawn and the page has a
// way back instead (the arrival screen is the hub there).
export function ActivityMenu({
  current,
  unreadCount = 0,
}: {
  current: MenuPage;
  unreadCount?: number;
}) {
  return (
    <nav aria-label={activityCopy.menuName} className="flex flex-col">
      {openGroups.map((group, index) => (
        <div
          key={group.heading}
          className={`flex flex-col gap-1 ${index > 0 ? 'mt-3 border-t border-stroke-subtle pt-4' : ''}`}
        >
          <p className="px-3 pb-2 text-label text-fg-muted">{group.heading}</p>
          {group.pages.map((page) => {
            const here = page === current;
            const count = page === 'notifications' ? unreadCount : 0;
            return (
              <Link
                key={page}
                href={serviceRoute(servicePaths[page])}
                aria-current={here ? 'page' : undefined}
                className={`flex items-center justify-between gap-2 rounded-control px-3 py-2.5 text-body focus-visible:focus-ring ${
                  here ? 'bg-layer-default font-medium text-fg-neutral' : 'text-fg-muted'
                }`}
              >
                {activityCopy[page]}
                {count > 0 ? (
                  <span className="min-w-5 rounded-full bg-brand-solid px-1.5 text-center text-label font-medium text-fg-on-brand">
                    <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
                    <span className="sr-only">{activityCopy.unread(count)}</span>
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
