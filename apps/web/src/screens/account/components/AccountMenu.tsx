import Link from 'next/link';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { accountMenuCopy } from '../model/accountCopy';

const pages = {
  account: servicePaths.settings,
  ...accountPaths,
  about: servicePaths.about,
} as const;

export type AccountMenuPage = keyof typeof pages;

// The pages in the menu's order, a line between the groups: the account, what the service says of itself, and leaving it.
const groups = [
  ['account', 'password', 'recoveryEmail', 'devices'],
  ['about'],
  ['delete'],
] as const satisfies readonly (readonly AccountMenuPage[])[];

// The settings' menu left of the page from lg (Owner 2026-12-28), which takes the place of the settings hub's list there:
// every page by its title and the page the member is on in heavy ink, the recovery address also while none is kept, and
// leaving the service apart in danger words. Below lg the hub's list is the way.
export function AccountMenu({ current }: { current: AccountMenuPage }) {
  return (
    <nav aria-label={accountMenuCopy.name} className="flex flex-col">
      {groups.map((group) => (
        <ul
          key={group[0]}
          className="flex flex-col border-t border-stroke-subtle py-2.5 first:border-t-0 first:pt-0 last:pb-0"
        >
          {group.map((page) => (
            <li key={page}>
              <Link
                href={serviceRoute(pages[page])}
                aria-current={page === current ? 'page' : undefined}
                className={`flex min-h-12 items-center rounded-control text-body focus-visible:focus-ring ${tone(page, page === current)}`}
              >
                {accountMenuCopy[page]}
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}

function tone(page: AccountMenuPage, here: boolean): string {
  if (here) return 'font-bold text-fg-neutral';
  return page === 'delete' ? 'text-fg-danger' : 'text-fg-muted hover:text-fg-neutral';
}
