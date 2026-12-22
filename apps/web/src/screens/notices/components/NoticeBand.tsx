'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { inlineLink } from '@/screens/ui/controls/buttons';
import { useFocusPageTitle } from '@/screens/ui/frame';
import { noticePath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { maintenanceTime, noticeBandCopy, noticeSeverityLabels } from '../model/noticeCopy';
import { noticeTone, type NoticeRow, type NoticeTone } from '../model/noticeRows';
import { noticeIcons } from './noticeLook';

const look: Record<Exclude<NoticeTone, 'neutral'>, { box: string; mark: string }> = {
  danger: { box: 'border-danger-stroke bg-danger-weak', mark: 'text-fg-danger' },
  caution: { box: 'border-caution-stroke bg-caution-weak', mark: 'text-fg-caution' },
};

// The notice band under the bar of a service page (ServicePage's and the arrival screen's `topNotice`): one notice, the
// most pressing, with its kind in words and its own icon, its summary, the way to read it and, when more are showing,
// the way to the notices. Only one band stands on a page (GOV.UK notification banner). It is a named region, not an
// alert: it is there when the page opens and is not news to announce. Closing it hides that notice from the band: the
// next one comes under the same close button, which keeps the keyboard, and after the last one the keyboard goes to the
// page's title.
const bandLink = 'inline-flex min-h-6 items-center';

export function NoticeBand({
  notices,
  inner,
  onClose,
}: {
  /** The band's notices, the most pressing first (bandNotices). */
  notices: readonly NoticeRow[];
  /** The width classes of the page column under the bar. */
  inner: string;
  onClose?: (id: string) => void;
}) {
  const focusPageTitle = useFocusPageTitle();
  const notice = notices[0];
  if (!notice) return null;
  const tone = noticeTone(notice.severity);
  const { box, mark } = look[tone === 'neutral' ? 'caution' : tone];
  const Icon = noticeIcons[notice.severity];
  const more = notices.length - 1;

  function close(id: string) {
    if (more === 0) focusPageTitle();
    onClose?.(id);
  }

  return (
    <section
      aria-label={noticeBandCopy.regionName}
      className={`border-b px-gutter text-body-sm lg:px-10 ${box}`}
    >
      <div className={`mx-auto flex w-full items-start gap-3 py-3 ${inner}`}>
        <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${mark}`} />
        <div className="flex min-w-0 flex-1 flex-col gap-1 break-keep">
          <p className="font-medium">
            <span className={mark}>{noticeSeverityLabels[notice.severity]}</span>
            <span aria-hidden="true" className="px-1.5 text-fg-muted">
              ·
            </span>
            {notice.title}
          </p>
          {notice.maintenance ? <p>{maintenanceTime(notice.maintenance)}</p> : null}
          <p className="line-clamp-2 text-fg-muted">{notice.summary}</p>
          {/* The links stand on their own line, not in a sentence, so each keeps a 24px high target. */}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <Link
              href={serviceRoute(noticePath(notice.id))}
              className={`${inlineLink} ${bandLink}`}
            >
              {noticeBandCopy.open}
            </Link>
            {more > 0 ? (
              <Link
                href={serviceRoute(servicePaths.notices)}
                className={`${inlineLink} ${bandLink}`}
              >
                {noticeBandCopy.more(more)}
              </Link>
            ) : null}
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            aria-label={noticeBandCopy.close}
            onClick={() => close(notice.id)}
            className="-my-2 -mr-2 flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        ) : null}
      </div>
    </section>
  );
}
