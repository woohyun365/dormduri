'use client';

import { ChevronRight, X } from 'lucide-react';
import Link from 'next/link';
import { useFocusPageTitle } from '@/screens/ui/frame';
import { noticePath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { noticeBandCopy, noticeSeverityLabels } from '../model/noticeCopy';
import { noticeTone, type NoticeRow } from '../model/noticeRows';

// The notice band under the bar of a service page (ServicePage's and the arrival screen's `topNotice`): one notice, the
// most pressing, as one line on the bar's own ground with a line under it (Owner PC9-Q61). Only the kind's word has a
// color. The words are the link to the notice; beside them, when more are showing, the way to the notices. On a phone
// the kind and a maintenance's time stand over the title. Only one band stands on a page (GOV.UK notification banner).
// It is a named region, not an alert: it is there when the page opens and is not news to announce. Closing it hides
// that notice from the band: the next one comes under the same close button, which keeps the keyboard, and after the
// last one the keyboard goes to the page's title.
export function NoticeBand({
  notices,
  inner,
  onClose,
}: {
  /** The band's notices, the most pressing first (bandNotices). */
  notices: readonly NoticeRow[];
  /** The width classes of the bar over it. */
  inner: string;
  onClose?: (id: string) => void;
}) {
  const focusPageTitle = useFocusPageTitle();
  const notice = notices[0];
  if (!notice) return null;
  const more = notices.length - 1;

  function close(id: string) {
    if (more === 0) focusPageTitle();
    onClose?.(id);
  }

  return (
    <section
      aria-label={noticeBandCopy.regionName}
      data-spacing="steady"
      className="border-b border-stroke-subtle bg-layer-default px-gutter lg:px-10"
    >
      <div className={`mx-auto flex w-full flex-wrap items-center justify-end gap-x-3 ${inner}`}>
        <Link
          href={serviceRoute(noticePath(notice.id))}
          className="flex min-h-14 min-w-0 grow basis-40 items-center large-text:basis-full gap-1.5 rounded-control py-2 focus-visible:focus-ring md:min-h-target-primary md:gap-3"
        >
          <span className="flex min-w-0 flex-col break-keep md:flex-row md:items-baseline md:gap-x-3">
            <span className="flex flex-wrap items-baseline gap-x-2 text-label md:contents">
              <span
                className={`shrink-0 font-semibold ${
                  noticeTone(notice.severity) === 'danger' ? 'text-fg-danger' : 'text-fg-caution'
                }`}
              >
                {noticeSeverityLabels[notice.severity]}
              </span>{' '}
              {notice.maintenance ? (
                <span className="text-fg-quiet md:order-last md:shrink-0">
                  {notice.maintenance}
                </span>
              ) : null}
            </span>{' '}
            <span className="min-w-0 text-body-sm font-medium wrap-anywhere">{notice.title}</span>
          </span>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-subtle-large" />
        </Link>
        {more > 0 ? (
          <Link
            href={serviceRoute(servicePaths.notices)}
            className="relative inline-flex min-h-target-primary shrink-0 items-center rounded-control text-label whitespace-nowrap text-fg-quiet underline underline-offset-4 focus-visible:focus-ring"
          >
            {noticeBandCopy.others(more)}
            <span className="sr-only">, {noticeBandCopy.toList}</span>
          </Link>
        ) : null}
        {onClose ? (
          <button
            type="button"
            aria-label={noticeBandCopy.close}
            onClick={() => close(notice.id)}
            className="-mr-3 flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        ) : null}
      </div>
    </section>
  );
}
