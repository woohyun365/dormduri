'use client';

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Bar } from '../feedback/Skeleton';
import { PageTitleFocus } from './pageTitle';
import { pageTitleText } from './pageTitleText';
import { PageTrail, type Crumb } from './PageTrail';
import { useOverflows } from './useOverflows';

const TitleRef = createContext<RefObject<HTMLHeadingElement | null> | null>(null);

/** Around what a list opened: its parts give the keyboard to its own title (useFocusPageTitle). */
export function PaneTitleScope({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  const focus = useCallback(() => title.current?.focus(), []);
  return (
    <TitleRef value={title}>
      <PageTitleFocus value={focus}>{children}</PageTitleFocus>
    </TitleRef>
  );
}

const looks = {
  /** A page's own name, until the list stands beside it. */
  page: {
    stack: 'gap-2',
    title: `${pageTitleText} text-balance panes:text-title-3 panes:font-bold panes:tracking-normal`,
    line: 'text-body',
  },
  /** Over a talk, which takes the room it can get: two lines at most (PaneTitleWhole has the rest). */
  talk: {
    stack: 'gap-0.5 md:gap-1.5',
    title: 'line-clamp-2 text-title-3 font-bold md:text-title-1 panes:text-title-3',
    line: 'text-body-sm md:text-body',
  },
};

// The title of what a list opened, with the pages above it until the list stands beside it and a line under it. In a
// PaneTitleScope.
export function PaneTitle({
  look,
  trail,
  title,
  reading = false,
  description,
}: {
  look: keyof typeof looks;
  trail: readonly Crumb[];
  title: string;
  /** The title is still being read: a screen reader hears `title`, and bars stand for it and the line under it. */
  reading?: boolean;
  description?: ReactNode;
}) {
  const ref = useContext(TitleRef);
  const { stack, title: text, line } = looks[look];
  return (
    <div className={`flex min-w-0 flex-col ${stack}`}>
      <div
        className={
          look === 'talk' ? 'group-data-low/page:hidden panes:hidden' : 'pb-2 panes:hidden'
        }
      >
        <PageTrail trail={trail} close={look === 'talk'} />
      </div>
      <h1 ref={ref} tabIndex={-1} className={`min-w-0 break-words focus:outline-none ${text}`}>
        {reading ? (
          <>
            <span className="sr-only">{title}</span>
            <Bar className="w-56" />
          </>
        ) : (
          title
        )}
      </h1>
      {reading ? (
        <div className={line}>
          <Bar className="w-40" />
        </div>
      ) : description ? (
        <p className={`${line} text-fg-quiet`}>{description}</p>
      ) : null}
    </div>
  );
}

/** The whole title where its two lines cut it, for the eye only: a screen reader has all of it in the heading. */
export function PaneTitleWhole({ title }: { title: string }) {
  const ref = useContext(TitleRef);
  const cut = useOverflows(ref);
  return cut ? (
    <p aria-hidden="true" className="text-title-3 font-bold break-words">
      {title}
    </p>
  ) : null;
}
