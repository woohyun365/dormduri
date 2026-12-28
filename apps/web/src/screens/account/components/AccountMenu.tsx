import Link from 'next/link';
import { accountPaths, type AccountPage } from '@/screens/ui/model/accountPaths';
import { accountMenuCopy } from '../model/accountCopy';

const pages = ['password', 'recoveryEmail', 'devices'] as const satisfies readonly AccountPage[];

// The account menu beside the screen's card from lg (frame K): the account pages by their titles, the page the member
// is on marked, the recovery address also while none is kept (Owner 2026-12-28), and leaving the service apart under a rule in danger words, with the same mark when it is the page
// (Owner 2026-12-09 "빨간 글자": a red surface would stay on screen while the member reads any other page). Below lg the
// menu is the page before, reached by the back control.
export function AccountMenu({ current }: { current: AccountPage }) {
  return (
    <nav aria-label={accountMenuCopy.name} className="flex flex-col gap-1">
      <p className="px-3 pb-2 text-label text-fg-muted">{accountMenuCopy.heading}</p>
      {pages.map((page) => (
        <MenuLink key={page} page={page} current={current} />
      ))}
      <div className="my-2 border-t border-stroke-subtle" />
      <MenuLink page="delete" current={current} danger />
    </nav>
  );
}

function MenuLink({
  page,
  current,
  danger = false,
}: {
  page: AccountPage;
  current: AccountPage;
  danger?: boolean;
}) {
  const here = page === current;
  const tone = danger
    ? `text-fg-danger ${here ? 'bg-layer-default font-medium' : ''}`
    : here
      ? 'bg-layer-default font-medium text-fg-neutral'
      : 'text-fg-muted';
  return (
    <Link
      href={accountPaths[page]}
      aria-current={here ? 'page' : undefined}
      className={`rounded-control px-3 py-2.5 text-body focus-visible:focus-ring ${tone}`}
    >
      {accountMenuCopy[page]}
    </Link>
  );
}
