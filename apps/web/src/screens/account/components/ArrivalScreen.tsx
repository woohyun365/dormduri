'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { useCallback, useRef, type ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import {
  DocumentBackground,
  moveInPicture,
  pageTitleText,
  PageTitleFocus,
  RevisionNoticeBand,
  ServiceBar,
  serviceBarWidth,
} from '@/screens/ui/frame';
import { toRevisionLines } from '@/screens/ui/model/revisionNotices';
import { ActivityBarLinks } from '@/screens/ui/nav';
import { arrivalCopy } from '../model/arrivalCopy';
import { LatestNotices, type LatestNotice } from './LatestNotices';

// Where a member lands after logging in until the Main screens open: the service bar with its icon links, then the move-in
// picture, large and with no card around it, with the words that the service is being prepared beside it from lg and under
// it below that, where a phone draws it from edge to edge (Owner 2026-12-28), and where enlarged text leaves no room beside
// it. The picture is dark in both palettes. Under them stand the newest notices; the account pages open from the settings
// hub behind the bar's gear (Owner 2026-12-16), which is also the one place to log out (Owner 2026-12-28).
// Above the bar the revision line of the landing, when a public document has a version announced. A service notice may
// stand as a band under the bar or as a window over the screen; closing the last band takes the keyboard to the title.
export function ArrivalScreen({
  revisionNotices = [],
  notices,
  palette = 'auto',
  unreadCount,
  topNotice,
  overlay,
}: {
  /** The announced versions the public reading API answered; none without an answer. */
  revisionNotices?: readonly LegalRevisionNotice[];
  /** The newest notices: null while they are read, none when there is none or they could not be read. */
  notices?: readonly LatestNotice[] | null;
  palette?: AuthPalette;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  /** A notice band under the bar, given the bar's width classes. */
  topNotice?: (width: string) => ReactNode;
  /** A notice window over the screen. */
  overlay?: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette, 'plain');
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
      <main className="w-full pb-12 md:px-gutter md:pt-9 lg:px-10 lg:py-14">
        {/* The words and the notices keep the bar's edges. */}
        <div className={`mx-auto flex w-full flex-col gap-10 lg:gap-12 ${serviceBarWidth}`}>
          <div className="flex flex-col gap-7 lg:flex-row lg:flex-wrap lg:items-center lg:gap-16">
            <div
              data-palette="dark"
              className="relative h-75 w-full shrink-0 overflow-hidden bg-layer-basement scheme-dark md:h-85 md:rounded-sheet lg:h-95 lg:w-130 lg:max-w-full"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- getImageProps gives the optimized src and srcset. */}
              <img
                {...moveInPicture(pictureSizes)}
                alt=""
                decoding="sync"
                className="absolute inset-0 size-full object-cover object-bottom"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-2 max-md:px-gutter lg:flex-1 lg:basis-80">
              <h1
                ref={titleRef}
                tabIndex={-1}
                className={`${pageTitleText} text-balance break-keep focus:outline-none`}
              >
                {arrivalCopy.title}
              </h1>
              <p className="text-body text-fg-quiet break-keep">{arrivalCopy.description}</p>
            </div>
          </div>
          <div className="max-md:px-gutter">
            <LatestNotices notices={notices} />
          </div>
        </div>
      </main>
      {overlay}
      <DocumentBackground />
    </div>
  );
}

// The bar's column, so each line of the revision band over it fits on one line from lg (Owner 2026-12-14).
const bandInner = `mx-auto box-content px-gutter lg:px-10 ${serviceBarWidth}`;

const pictureSizes = '(min-width: 1024px) 520px, (min-width: 768px) 640px, 100vw';
