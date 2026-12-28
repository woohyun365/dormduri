'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { ChevronRight, Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useRef, type ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import {
  DocumentBackground,
  moveInPicture,
  PageTitleFocus,
  PictureCard,
  pictureCardPage,
  RevisionNoticeBand,
  ServiceBar,
  serviceBarWidth,
} from '@/screens/ui/frame';
import { activityCopy } from '@/screens/ui/model/activityCopy';
import { toRevisionLines } from '@/screens/ui/model/revisionNotices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityBarLinks, serviceRoute } from '@/screens/ui/nav';
import { arrivalCopy } from '../model/arrivalCopy';

// Where a member lands after logging in until the Main screens open: the service bar with its icon links, then in the
// middle the picture card, the move-in picture framed over the words that the service is being prepared (Owner 2026-12-12:
// "C 액자로 하고", the card following the OS color setting with the picture dark in both). Under the words the notices open;
// the account pages open from the settings hub behind the bar's gear (Owner 2026-12-16), which is also the one place to log
// out (Owner 2026-12-28).
// Above the bar the revision line of the landing, when a public document has a version announced. A service notice may
// stand as a band under the bar or as a window over the screen; closing the last band takes the keyboard to the title.
export function ArrivalScreen({
  revisionNotices = [],
  palette = 'auto',
  unreadCount,
  topNotice,
  overlay,
}: {
  /** The announced versions the public reading API answered; none without an answer. */
  revisionNotices?: readonly LegalRevisionNotice[];
  palette?: AuthPalette;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  /** A notice band under the bar, given the bar's width classes. */
  topNotice?: (width: string) => ReactNode;
  /** A notice window over the screen. */
  overlay?: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useCallback(() => titleRef.current?.focus(), []);
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      <RevisionNoticeBand lines={toRevisionLines(revisionNotices)} inner={bandInner} />
      <ServiceBar
        homeHref={AUTH_ARRIVAL_PATH}
        actions={<ActivityBarLinks unreadCount={unreadCount} />}
      />
      <PageTitleFocus value={focusTitle}>{topNotice?.(serviceBarWidth)}</PageTitleFocus>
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
          <div className="mt-3 w-full max-w-72">
            <NoticesLink />
          </div>
        </PictureCard>
      </main>
      {overlay}
      <DocumentBackground />
    </div>
  );
}

// The bar's column, so each line of the revision band over it fits on one line from lg (Owner 2026-12-14).
const bandInner = `mx-auto box-content px-gutter lg:px-10 ${serviceBarWidth}`;

// The notices, the one page the card opens (Owner 2026-12-16): the others open from the bar, the help center and the
// member's hub.
function NoticesLink() {
  return (
    <nav aria-label={activityCopy.notices}>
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
