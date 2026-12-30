'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import {
  inlineLink,
  quietButton,
  tallPrimaryButton,
  tallQuietButton,
} from '@/screens/ui/controls/buttons';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { ModalLayer, windowBox } from '@/screens/ui/overlay';
import { noticeDetailCopy, noticeWindowCopy as copy } from '../model/noticeCopy';
import type { WindowNotice } from '../model/noticeRows';
import { NoticeBody } from './NoticeBody';

// The window critical notices open over the arrival screen, once per visit: one notice at a time in three parts (Owner
// PC9-Q62), a head with which of how many it is and the close control, the notice's whole text, and the buttons. A long
// text scrolls between the head and the buttons, which stay. '다음 공지' goes to the next and '닫기' ends it on the last,
// and from the second '이전 공지' goes back (Owner OUX-Q18). '다시 보지 않기' sets that notice aside for good and takes it
// out of this window too, so going back does not show it again. The window keeps the notices it opened with. The keyboard
// lands on '다음 공지'. Each way out is its own answer, as each is remembered in its own way (Notices plan D-NC3): '닫기'
// and the close control for the day, as are the notices passed before a last '다시 보지 않기' (Owner 2026-12-23), and Esc
// or the back gesture for nothing but this visit. A notice whose text could not be read shows its summary and the link to
// its page, which counts as read for the day.
export function NoticeWindow({
  notices,
  onClose,
  onOpen,
  onHide,
  onDismiss,
}: {
  /** The window's notices when it opens, with their texts. */
  notices: readonly WindowNotice[];
  /** '닫기', the close control, or the last notice hidden: every notice still in the window, for today. */
  onClose: (ids: readonly string[]) => void;
  /** The link of a notice without its text opened that notice's page. */
  onOpen: (id: string) => void;
  /** '다시 보지 않기' on this notice, for good; on the last one `onClose` follows with the notices passed before it. */
  onHide: (id: string) => void;
  /** The window is over without an answer to remember. */
  onDismiss: () => void;
}) {
  const id = useId();
  const [shown, setShown] = useState(notices);
  const [index, setIndex] = useState(0);
  const forward = useRef<HTMLButtonElement>(null);
  const notice = shown[index];
  if (!notice) return null;
  const last = index >= shown.length - 1;

  const close = () => onClose(shown.map((row) => row.id));

  function hide(hidden: string) {
    onHide(hidden);
    const kept = shown.filter((row) => row.id !== hidden);
    // The notices after it move up, so the same place now holds the next one.
    if (!last) setShown(kept);
    else if (kept.length > 0) onClose(kept.map((row) => row.id));
    else onDismiss();
  }

  return (
    <ModalLayer
      key={notice.id}
      labelledBy={`${id}-place ${id}-title`}
      onDismiss={onDismiss}
      initialFocusRef={forward}
    >
      <div className={`${windowBox} notice-window-height md:max-w-120`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stroke-subtle bg-control-fill py-2 pr-2 pl-5 short:py-0.5">
          <p id={`${id}-place`} className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-body-sm font-semibold text-fg-danger">{copy.kind}</span>{' '}
            {shown.length > 1 ? (
              <span className="shrink-0 text-label text-fg-quiet">
                {copy.place(index + 1, shown.length)}
              </span>
            ) : null}
          </p>
          <button
            type="button"
            aria-label={copy.closeWindow}
            onClick={close}
            // On a low screen it stands at the window's edge, which would cut a ring around it.
            className="flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring short:focus-visible:focus-ring-inset"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div
          role="region"
          aria-labelledby={`${id}-title`}
          // Safari does not let the keyboard into a scrolled box by itself.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="flex min-h-0 flex-col gap-3.5 overflow-y-auto overscroll-contain px-5 pt-5 pb-6 break-keep focus-visible:focus-ring-inset"
        >
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-title`} className="text-title-3 font-bold wrap-anywhere">
              {notice.title}
            </h2>
            <p className="text-label text-fg-quiet">
              {noticeDetailCopy.published(notice.publishedAt)}
            </p>
          </div>
          <div className="flex flex-col gap-3 text-body">
            {notice.body === null ? (
              <>
                <p className="wrap-anywhere">{notice.summary}</p>
                <Link
                  href={serviceRoute(noticePath(notice.id))}
                  onClick={() => onOpen(notice.id)}
                  className={`${inlineLink} inline-flex min-h-6 items-center self-start`}
                >
                  {copy.open}
                </Link>
              </>
            ) : (
              <NoticeBody body={notice.body} />
            )}
          </div>
        </div>
        {/* With large text the row keeps closer to the edges, and on a phone its buttons to their words, so that going back and
            on stay side by side. A desktop screen enlarged to 400% (short and narrow) does the same with all three, or a second
            row would leave the text one line. */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-stroke-subtle px-5 py-3 short:py-1 large-text:px-2.5 large-text:py-2 short:max-[24rem]:gap-1 short:max-[24rem]:px-2">
          <button
            type="button"
            onClick={() => hide(notice.id)}
            className={`${quietButton} -ml-3 text-fg-quiet large-text:ml-0 short:max-[24rem]:ml-0 short:max-[24rem]:px-2`}
          >
            {copy.hide}
          </button>
          <div className="ml-auto flex flex-wrap justify-end gap-2 large-text:gap-1 short:max-[24rem]:gap-1">
            {index > 0 ? (
              <button
                type="button"
                onClick={() => setIndex((current) => current - 1)}
                className={`${tallQuietButton} shrink-0 max-md:px-4 large-text:px-3 short:max-[24rem]:px-2.5`}
              >
                {copy.previous}
              </button>
            ) : null}
            {/* The look fills its row; the box keeps it as wide as its word. */}
            <div className="shrink-0">
              <button
                ref={forward}
                type="button"
                onClick={last ? close : () => setIndex((current) => current + 1)}
                className={`${tallPrimaryButton} max-md:px-4 large-text:px-3 short:max-[24rem]:px-2.5`}
              >
                {last ? copy.close : copy.next}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalLayer>
  );
}
