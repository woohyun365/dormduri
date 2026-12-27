import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import { LoadStatus } from '../feedback/LoadStatus';
import { activityCopy } from '../model/activityCopy';
import { phaseOf, type LoadState } from '../model/loadState';
import { ListSkeleton } from './ListSkeleton';

// The list beside a detail page from 2xl (Owner OUX-Q16; Android's list-detail layout shows the list and the detail
// side by side in large windows): the list's name, its first rows with the open one marked, and a link to the whole
// list. It only helps the page: when it cannot load it says so in one line, over its last rows if it has them until they are
// read, and the page goes on (the way up to the list stays above the page's title).
export function ListPane<T>({
  title,
  href,
  list,
  children,
}: {
  title: string;
  href: Route;
  list: LoadState<T>;
  /** The rows of a read list (an ItemList with the open row marked). */
  children: (value: T) => ReactNode;
}) {
  const copy = activityCopy.pane;
  const phase = phaseOf(list);
  return (
    <aside aria-label={title} className="fades-beside flex flex-col gap-3">
      <p className="px-1 text-label text-fg-muted">{title}</p>
      <LoadStatus side status={phase} copy={copy.load}>
        <ListSkeleton rows={6} meta />
      </LoadStatus>
      {phase === 'unavailable' || phase === 'retrying' ? (
        <p className="px-1 text-body-sm text-fg-muted">{copy.failed}</p>
      ) : null}
      {list.status === 'ready' ? children(list.value) : null}
      <div>
        <Link href={href} className={`${quietButton} -ml-2`}>
          {copy.all}
        </Link>
      </div>
    </aside>
  );
}
