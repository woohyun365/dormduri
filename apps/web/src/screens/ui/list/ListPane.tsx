import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import { activityCopy } from '../model/activityCopy';
import type { LoadState } from '../model/loadState';

// The list beside a detail page from 2xl (Owner OUX-Q16; Android's list-detail layout shows the list and the detail
// side by side in large windows): the list's name, its first rows with the open one marked, and a link to the whole
// list. It only helps the page: while it loads, or when it cannot load, it says so in one line and the page goes on
// (the way up to the list stays above the page's title).
export function ListPane<T>({
  title,
  href,
  list,
  children,
}: {
  title: string;
  href: string;
  list: LoadState<T>;
  /** The rows of a read list (an ItemList with the open row marked). */
  children: (value: T) => ReactNode;
}) {
  const copy = activityCopy.pane;
  return (
    <aside aria-label={title} className="flex flex-col gap-3">
      <p className="px-1 text-label text-fg-muted">{title}</p>
      {list.status === 'ready' ? (
        children(list.value)
      ) : list.status === 'unavailable' ? (
        <p className="px-1 text-body-sm text-fg-muted">{copy.failed}</p>
      ) : (
        <p role="status" className="px-1 text-body-sm text-fg-muted">
          {copy.loading}
        </p>
      )}
      <div>
        <Link href={href as Route} className={`${quietButton} -ml-2`}>
          {copy.all}
        </Link>
      </div>
    </aside>
  );
}
