'use client';

import { SearchX } from 'lucide-react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import { Bar, EmptyState, LoadStatus, Skeleton, useFirstReading } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ListPane } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute, type ActivityViewer } from '@/screens/ui/nav';
import { maintenanceName, noticeDetailCopy, noticesCopy } from '../model/noticeCopy';
import type { NoticeDetail, NoticePage } from '../model/noticeRows';
import { NoticeBody } from './NoticeBody';
import { KindAndDay, NoticePaneRows } from './NoticeRows';

/** Reading one notice: its read's state, or none to show (ended, taken down or never there). */
export type NoticeRead = LoadState<NoticeDetail> | { readonly status: 'missing' };

const text = 'flex flex-col gap-4 border-t border-stroke-subtle pt-6 text-body-lg break-keep';

// One notice (/notices/[id]), public: its kind and the day it was published under its title, the time of a maintenance
// between two lines, then the body as the operator wrote it (paragraphs split at blank lines). The way up to the notices is always shown. A notice that cannot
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
  const first = useFirstReading(notice.status === 'loading');
  return (
    <ActivityPage
      current="notices"
      viewer={viewer}
      homeHref="/"
      back={[{ href: serviceRoute(servicePaths.notices), label: copy.back }]}
      palette={palette}
      listPane={
        list ? (
          <ListPane title={noticesCopy.title} href={serviceRoute(servicePaths.notices)} list={list}>
            {(page) => <NoticePaneRows rows={page.rows} currentId={detail?.id} />}
          </ListPane>
        ) : undefined
      }
      title={detail?.title ?? (notice.status === 'missing' ? copy.missing.title : copy.title)}
      titleSize="record"
      reading={first}
      description={
        detail ? (
          <KindAndDay severity={detail.severity} publishedAt={detail.publishedAt} />
        ) : undefined
      }
    >
      <LoadStatus
        status={phaseOf(notice)}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <Skeleton className={text}>
          <div>
            <Bar className="w-full" />
            <Bar className="w-full" />
            <Bar className="w-3/5" />
          </div>
          <div>
            <Bar className="w-full" />
            <Bar className="w-2/5" />
          </div>
        </Skeleton>
      </LoadStatus>
      {notice.status === 'missing' ? (
        <EmptyState
          plain
          icon={SearchX}
          title={copy.missing.title}
          description={copy.missing.detail}
          action={
            <UpLink href={serviceRoute(servicePaths.notices)} className={secondaryButton}>
              {copy.missing.action}
            </UpLink>
          }
        />
      ) : notice.status === 'ready' ? (
        <article className={text}>
          {notice.value.maintenance ? (
            <p className="-mt-6 mb-2 flex flex-wrap gap-x-6 border-b border-stroke-subtle py-4.5 text-body">
              <span className="text-fg-quiet">{maintenanceName}</span>{' '}
              <strong className="font-semibold">{notice.value.maintenance}</strong>
            </p>
          ) : null}
          <NoticeBody body={notice.value.body} />
          {notice.value.updatedAt ? (
            <p className="text-body-sm text-fg-quiet">{copy.updated(notice.value.updatedAt)}</p>
          ) : null}
        </article>
      ) : null}
    </ActivityPage>
  );
}
