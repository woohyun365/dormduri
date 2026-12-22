'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { ChevronRight, Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useRef, type ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { secondaryButton } from '@/screens/ui/controls';
import { authRootProps, FormMessage, type AuthPalette } from '@/screens/ui/form';
import {
  DocumentBackground,
  moveInPicture,
  PageTitleFocus,
  PictureCard,
  pictureCardPage,
  RevisionNoticeBand,
  ServiceBar,
} from '@/screens/ui/frame';
import { accountPaths, type AccountPage } from '@/screens/ui/model/accountPaths';
import { activityCopy } from '@/screens/ui/model/activityCopy';
import { toRevisionLines } from '@/screens/ui/model/revisionNotices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityBarLinks, serviceRoute } from '@/screens/ui/nav';
import { accountMenuCopy } from '../model/accountCopy';
import { arrivalCopy } from '../model/arrivalCopy';
import { AccountBar, accountGroupWidth } from './AccountFrame';

export type LogoutState = 'idle' | 'pending' | 'failed';

/**
 * The arrival screen once the activity, settings and member pages are open (Owner 2026-12-16):
 * the bar's icon links and, in the card, the notices in place of the account rows, which the settings hub holds.
 */
export type ArrivalActivity = { readonly unreadCount: number };

// Where a member lands after logging in until the Main screens open: the account bar, then in the
// middle the picture card, the move-in picture framed over the words that the service is being prepared and the
// way to log out (Owner 2026-12-12: "C 액자로 하고", the card following the OS color setting with the picture dark
// in both). Logging out is the only action and can be undone by logging in again, so it is a calm secondary
// button, as everywhere else in the service, rather than the brand fill or danger red (Owner 2026-12-12 asked about
// red words; red stays for leaving the service and ending another device's login). The button takes no second press
// while logging out but keeps the focus. A logout that failed says so and keeps the button for another try. Above the
// logout the account pages open, leaving the service apart in danger words, as in the account menu (Owner 2026-12-09).
// Above the bar the revision line of the landing, when a public document has a version announced. A service notice may
// stand as a band under the bar or as a window over the screen, with or without `activity`; closing the last band takes
// the keyboard to the title. The route gives no
// `activity` until the pull request that opens /settings and /me in production: this screen is open there already, and
// without the account rows a member would have no way to those pages (Owner 2026-12-21).
export function ArrivalScreen({
  logout,
  onLogout,
  revisionNotices = [],
  palette = 'auto',
  activity,
  topNotice,
  overlay,
}: {
  logout: LogoutState;
  onLogout: () => void;
  /** The announced versions the public reading API answered; none without an answer. */
  revisionNotices?: readonly LegalRevisionNotice[];
  palette?: AuthPalette;
  activity?: ArrivalActivity;
  /** A notice band under the bar, given the bar column's width classes. */
  topNotice?: (width: string) => ReactNode;
  /** A notice window over the screen. */
  overlay?: ReactNode;
}) {
  const pending = logout === 'pending';
  const { className, ...root } = authRootProps(palette);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useCallback(() => titleRef.current?.focus(), []);
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      <RevisionNoticeBand lines={toRevisionLines(revisionNotices)} inner={bandInner} />
      {activity ? (
        <ServiceBar
          homeHref={AUTH_ARRIVAL_PATH}
          actions={<ActivityBarLinks unreadCount={activity.unreadCount} />}
        />
      ) : (
        <AccountBar />
      )}
      <PageTitleFocus value={focusTitle}>
        {topNotice?.(activity ? 'max-w-110' : `max-w-110 ${accountGroupWidth}`)}
      </PageTitleFocus>
      <main className={pictureCardPage}>
        <PictureCard picture={moveInPicture()}>
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="text-title-1 font-bold text-balance break-keep focus:outline-none"
          >
            {arrivalCopy.title}
          </h1>
          <p className="text-body text-fg-muted break-keep">{arrivalCopy.description}</p>
          <div className="mt-3 flex w-full max-w-72 flex-col gap-3">
            {activity ? <NoticesLink /> : <AccountLinks />}
            {logout === 'failed' ? <FormMessage>{arrivalCopy.logoutFailed}</FormMessage> : null}
            <button
              type="button"
              onClick={pending ? undefined : onLogout}
              aria-disabled={pending ? 'true' : undefined}
              className={`${secondaryButton} w-full`}
            >
              {arrivalCopy.logout}
            </button>
          </div>
          <p role="status" className="sr-only">
            {pending ? arrivalCopy.loggingOut : ''}
          </p>
        </PictureCard>
      </main>
      {overlay}
      <DocumentBackground />
    </div>
  );
}

// The band's lines over the account bar's column, from lg the account group's width, where each line fits on one line.
const bandInner = `mx-auto box-content max-w-110 px-gutter lg:px-10 ${accountGroupWidth}`;

const linkPages = ['password', 'devices', 'delete'] as const satisfies readonly AccountPage[];

// The account pages as rows of one bordered list, each with its arrow; leaving the service in danger words.
function AccountLinks() {
  return (
    <nav aria-label={accountMenuCopy.name}>
      <ul className="flex flex-col divide-y divide-stroke-subtle rounded-control border border-stroke-subtle bg-layer-default text-left">
        {linkPages.map((page) => (
          <li key={page}>
            <Link
              href={accountPaths[page]}
              className={`flex min-h-target-primary items-center justify-between gap-2 rounded-control px-4 text-body-sm font-medium focus-visible:focus-ring ${
                page === 'delete' ? 'text-fg-danger' : 'text-fg-neutral'
              }`}
            >
              {accountMenuCopy[page]}
              <ChevronRight aria-hidden="true" className="size-4 text-fg-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// The notices, the one activity page the card holds (Owner 2026-12-16): the others open from the bar and the member's hub.
function NoticesLink() {
  return (
    <nav aria-label={activityCopy.menuName}>
      <ul className="flex flex-col rounded-control border border-stroke-subtle bg-layer-default text-left">
        <li>
          <Link
            href={serviceRoute(servicePaths.notices)}
            className="flex min-h-target-primary items-center gap-3 rounded-control px-4 text-body-sm font-medium text-fg-neutral focus-visible:focus-ring"
          >
            <Megaphone aria-hidden="true" className="size-4 text-fg-muted" />
            <span className="flex-1">{activityCopy.notices}</span>
            <ChevronRight aria-hidden="true" className="size-4 text-fg-muted" />
          </Link>
        </li>
      </ul>
    </nav>
  );
}
