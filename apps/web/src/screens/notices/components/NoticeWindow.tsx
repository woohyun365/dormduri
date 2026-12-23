'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { primaryButton, quietButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { QuestionDialog } from '@/screens/ui/overlay';
import { noticeWindowCopy } from '../model/noticeCopy';
import type { NoticeRow } from '../model/noticeRows';

// The window critical notices open over the arrival screen, once per visit: one notice at a time with which of how
// many it is, '다음 공지' to the next and '닫기' on the last, and from the second '이전 공지' back (Owner OUX-Q18).
// '다시 보지 않기' sets that notice aside for good and takes it out of this window too, so going back does not show it
// again. The window keeps the notices it opened with. The keyboard lands on '다음 공지'. Each way out is its own answer,
// as each is remembered in its own way (Notices plan D-NC3): '닫기' for the day, as are the notices passed before a last
// '다시 보지 않기' (Owner 2026-12-23), '공지 보기' for that notice only, and Esc or the back gesture for nothing but this
// visit.
export function NoticeWindow({
  notices,
  onClose,
  onOpen,
  onHide,
  onDismiss,
}: {
  /** The window's notices when it opens (windowNotices). */
  notices: readonly NoticeRow[];
  /** The last notice was closed or hidden: every notice still in the window, for today. */
  onClose: (ids: readonly string[]) => void;
  /** '공지 보기' opened this notice's page. */
  onOpen: (id: string) => void;
  /** '다시 보지 않기' on this notice, for good; on the last one `onClose` follows with the notices passed before it. */
  onHide: (id: string) => void;
  /** The window is over without an answer to remember. */
  onDismiss: () => void;
}) {
  const [shown, setShown] = useState(notices);
  const [index, setIndex] = useState(0);
  const forward = useRef<HTMLButtonElement>(null);
  const notice = shown[index];
  if (!notice) return null;
  const last = index >= shown.length - 1;
  const copy = noticeWindowCopy;

  function next() {
    if (last) onClose(shown.map(({ id }) => id));
    else setIndex((current) => current + 1);
  }

  function hide(id: string) {
    onHide(id);
    const kept = shown.filter((row) => row.id !== id);
    // The notices after it move up, so the same place now holds the next one.
    if (!last) setShown(kept);
    else if (kept.length > 0) onClose(kept.map((row) => row.id));
    else onDismiss();
  }

  return (
    <QuestionDialog
      key={notice.id}
      eyebrow={copy.eyebrow(index + 1, shown.length)}
      title={notice.title}
      description={notice.summary}
      onDismiss={onDismiss}
      initialFocusRef={forward}
      actions={
        <div className="flex w-full flex-col gap-2">
          <div className="flex gap-2">
            {index > 0 ? (
              <button
                type="button"
                onClick={() => setIndex((current) => current - 1)}
                className={`${secondaryButton} min-w-0 flex-1`}
              >
                {copy.previous}
              </button>
            ) : null}
            <button
              ref={forward}
              type="button"
              onClick={next}
              className={`${primaryButton} min-w-0 flex-1`}
            >
              {last ? copy.close : copy.next}
            </button>
          </div>
          <Link
            href={serviceRoute(noticePath(notice.id))}
            onClick={() => onOpen(notice.id)}
            className={`${secondaryButton} w-full`}
          >
            {copy.open}
          </Link>
          <button
            type="button"
            onClick={() => hide(notice.id)}
            className={`${quietButton} justify-center text-fg-muted`}
          >
            {copy.hide}
          </button>
        </div>
      }
    />
  );
}
