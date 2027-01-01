'use client';

import { X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { tallDangerButton, tallPrimaryButton, tallQuietButton } from '../controls/buttons';
import { ModalLayer, windowBox } from './ModalLayer';
import { useBackDismiss } from './useBackDismiss';
import { useScrollEdges } from './useScrollEdges';

// A question over the screen (leaving signup, unblocking): a window in the middle with its two answers side by side, the one
// that keeps things as they are first (Owner 2026-12-29). It opens with the focus on that one, and Esc answers the
// same. While what was confirmed runs (`running`) neither answer takes a press and the focus stays.
// What it asks besides (why the member leaves) stands between the question and its answers and scrolls there on a low
// screen, so the answers stay in view. Such a question takes the height of the screen but for a narrow edge, and while it
// hides more, its words fade at the end where they go on (Owner 2027-01-01); a row the keyboard is on and the line being
// written stand clear of the faded part. On a phone on its side (on-side) such a question is wider and closer: under a title and two rows of answers
// the list had one line left (Owner 2026-12-27). Another screen too short for the title and the answers (short), or one
// whose text is enlarged until they fill it (cramped-low), scrolls the whole question from its title down: nothing would be
// left for the list.
export function QuestionDialog({
  title,
  description,
  cancel,
  confirm,
  danger = false,
  running = null,
  onCancel,
  onConfirm,
  children,
}: {
  title: string;
  /** What else there is to know before answering; a question that says it all has none. */
  description?: string;
  cancel: string;
  confirm: ReactNode;
  /** What is confirmed cannot be undone or takes something away. */
  danger?: boolean;
  /** What a screen reader hears while the confirmed action runs. */
  running?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const busy = running !== null;
  const moreRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(moreRef);
  const answer = children ? 'on-side:min-h-target-primary' : '';
  return (
    <ModalLayer
      role="alertdialog"
      labelledBy={`${id}-title`}
      describedBy={description ? `${id}-description` : undefined}
      onDismiss={busy ? () => undefined : onCancel}
      initialFocusRef={cancelRef}
      narrowEdge={Boolean(children)}
    >
      <div
        className={`${windowBox} md:max-w-100 ${children ? 'max-h-full on-side:max-w-160 short:max-h-none short:shrink-0 cramped-low:max-h-none cramped-low:shrink-0 md:on-side:max-w-160 short:on-side:max-h-full short:on-side:shrink' : 'shrink-0'}`}
      >
        <div
          className={`flex shrink-0 flex-col gap-1 px-6 pt-6.5 break-keep ${children ? 'pb-2 on-side:pt-3' : description ? '' : 'pb-2'}`}
        >
          <h2 id={`${id}-title`} className="question-title text-title-3 font-bold wrap-anywhere">
            {title}
          </h2>
          {description ? (
            <p id={`${id}-description`} className="text-body text-fg-quiet wrap-anywhere">
              {description}
            </p>
          ) : null}
        </div>
        {children ? (
          <div
            ref={moreRef}
            // Its controls are off while it runs: the part that scrolls takes the keyboard itself, so it can still be scrolled.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={busy ? 0 : undefined}
            className={`relative min-h-0 overflow-y-auto overscroll-contain px-6 pt-3 pb-1 focus-visible:focus-ring-inset scroll-py-8 [&_input]:scroll-my-3 short:overflow-visible cramped-low:overflow-visible on-side:overflow-y-auto on-side:pt-1 short:on-side:pt-0 ${edges.above ? 'fade-above' : ''} ${edges.below ? 'fade-below' : ''}`}
          >
            {/* One box of all of it, whose size useScrollEdges follows as parts come and go. */}
            <div>{children}</div>
          </div>
        ) : null}
        <div
          className={`answer-row shrink-0 px-4 pt-5.5 pb-4 ${children ? 'on-side:py-3 short:on-side:py-2' : ''}`}
        >
          <button
            ref={cancelRef}
            type="button"
            onClick={busy ? undefined : onCancel}
            aria-disabled={busy ? 'true' : undefined}
            className={`${tallQuietButton} ${answer}`}
          >
            {cancel}
          </button>
          <button
            type="button"
            onClick={busy ? undefined : onConfirm}
            aria-disabled={busy ? 'true' : undefined}
            className={`${danger ? tallDangerButton : tallPrimaryButton} ${answer}`}
          >
            {confirm}
          </button>
          <p role="status" className="sr-only">
            {running}
          </p>
        </div>
      </div>
    </ModalLayer>
  );
}

// A window to read over the screen (a legal document): the whole screen on a phone, a window in the middle from md
// (Owner 2026-12-28). The close control, Esc, going back and, where the screen shows around it, a press outside close it.
// Its title stands at the head of the text and scrolls with it; once it is out of sight the bar over the text says it
// again, beside the close control that stays. Only the text scrolls. It takes the keyboard after the close control, so
// the arrow keys scroll it.
export function ReadingDialog({
  title,
  closeLabel,
  onDismiss,
  children,
}: {
  title: string;
  closeLabel: string;
  onDismiss: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [titlePassed, setTitlePassed] = useState(false);
  useBackDismiss(onDismiss);
  return (
    <ModalLayer labelledBy={`${id}-title`} onDismiss={onDismiss} dismissOnOutside fillsPhone>
      <div className="flex min-h-0 w-full flex-1 flex-col bg-layer-floating pb-safe-area md:my-auto md:max-h-window md:max-w-180 md:flex-initial md:rounded-sheet md:border md:border-stroke-subtle md:pb-0">
        <div
          className={`flex min-h-14 shrink-0 items-center justify-between gap-3 border-b pr-2 pl-5 md:pr-3 md:pl-10 ${titlePassed ? 'border-stroke-subtle' : 'border-transparent'}`}
        >
          {/* The dialog is named by the title in the text. */}
          <span
            aria-hidden="true"
            className={`min-w-0 truncate text-body font-bold ${titlePassed ? '' : 'invisible'}`}
          >
            {title}
          </span>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onDismiss}
            className="flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted hover:text-fg-neutral focus-visible:focus-ring"
          >
            <X aria-hidden="true" className="size-5.5" />
          </button>
        </div>
        {/* relative: the title's place is measured in it, and what is drawn for screen readers only stays in its scroll. */}
        <div
          role="region"
          aria-labelledby={`${id}-title`}
          // Safari does not let the keyboard into a scrolled box by itself.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          onScroll={(event) => {
            const heading = titleRef.current;
            if (!heading) return;
            setTitlePassed(
              event.currentTarget.scrollTop >= heading.offsetTop + heading.offsetHeight,
            );
          }}
          className="relative min-h-0 overflow-y-auto overscroll-contain px-5 pt-2 pb-10 focus-visible:focus-ring-inset md:rounded-b-sheet md:px-10 md:pb-12"
        >
          <h2 ref={titleRef} id={`${id}-title`} className="text-title-1 font-bold text-balance">
            {title}
          </h2>
          {children}
        </div>
      </div>
    </ModalLayer>
  );
}
