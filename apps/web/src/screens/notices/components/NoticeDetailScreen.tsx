'use client';

import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus, StatusBadge } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ListPane } from '@/screens/ui/list';
import type { LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute, type ActivityViewer } from '@/screens/ui/nav';
import {
  maintenanceTime,
  noticeDetailCopy,
  noticeSeverityLabels,
  noticesCopy,
} from '../model/noticeCopy';
import { noticeTone, type NoticeDetail, type NoticePage } from '../model/noticeRows';
import { NoticeRows } from './NoticeRows';

/** Reading one notice: its read's state, or none to show (ended, taken down or never there). */
export type NoticeRead = LoadState<NoticeDetail> | { readonly status: 'missing' };

// One notice (/notices/[id]), public: its kind, the day it was published and until when it shows, then the body as the
// operator wrote it (paragraphs split at blank lines). The way up to the notices is always shown. A notice that cannot
// be shown says so with the way to the list. From 2xl the notices' first page stands beside it with this notice's row
// marked (Owner OUX-Q16).
export function NoticeDetailScreen({
  viewer,
  notice,
  list,
  onRetry,
  palette = 'auto',
}: {
  viewer: ActivityViewer;
  notice: NoticeRead;
  /** The notices' first page, for the list beside the notice from 2xl. */
  list?: LoadState<NoticePage>;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = noticeDetailCopy;
  const detail = notice.status === 'ready' ? notice.value : null;
  return (
    <ActivityPage
      current="notices"
      viewer={viewer}
      homeHref="/"
      back={{ href: serviceRoute(servicePaths.notices), label: copy.back }}
      palette={palette}
      listPane={
        list ? (
          <ListPane title={noticesCopy.title} href={serviceRoute(servicePaths.notices)} list={list}>
            {(page) => <NoticeRows rows={page.rows} currentId={detail?.id} compact />}
          </ListPane>
        ) : undefined
      }
      title={detail?.title ?? (notice.status === 'missing' ? copy.missing.title : copy.title)}
      description={
        detail ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={noticeTone(detail.severity)}>
              {noticeSeverityLabels[detail.severity]}
            </StatusBadge>
            <span>
              {copy.published(detail.publishedAt)}
              {detail.until ? ` · ${copy.until(detail.until)}` : ''}
            </span>
          </span>
        ) : undefined
      }
    >
      {notice.status === 'missing' ? (
        <EmptyState
          icon={SearchX}
          title={copy.missing.title}
          description={copy.missing.detail}
          action={
            <Link href={serviceRoute(servicePaths.notices)} className={secondaryButton}>
              {copy.missing.action}
            </Link>
          }
        />
      ) : notice.status !== 'ready' ? (
        <LoadStatus phase={notice.status} copy={copy.load} onRetry={onRetry} />
      ) : (
        <article className="flex flex-col gap-4 rounded-panel border border-stroke-subtle bg-layer-default p-5 text-body break-keep">
          {notice.value.maintenance ? (
            <p className="font-medium">{maintenanceTime(notice.value.maintenance)}</p>
          ) : null}
          {notice.value.body.split(/\n{2,}/).map((paragraph, index) => (
            // The paragraphs keep the body's own order, so their place is their key.
            <p key={index} className="whitespace-pre-line">
              {paragraph}
            </p>
          ))}
          {notice.value.updatedAt ? (
            <p className="text-label text-fg-muted">{copy.updated(notice.value.updatedAt)}</p>
          ) : null}
        </article>
      )}
    </ActivityPage>
  );
}
