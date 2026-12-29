'use client';

import { X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ModalLayer } from './ModalLayer';
import { useBackDismiss } from './useBackDismiss';

// A question over the screen (leaving signup): it is closed by its answers, and Esc is the answer that keeps the screen.
// What it asks besides (why the member leaves) stands between the question and its answers and scrolls there on a short
// screen, so the answers stay in view. On a phone on its side (on-side) such a question is wider and closer, with its
// answers side by side: under a title and two rows of them the list had one line left (Owner 2026-12-27). Another screen
// too short for the title and the answers (short) scrolls the whole question: nothing would be left for the list.
export function QuestionDialog({
  title,
  description,
  onDismiss,
  actions,
  initialFocusRef,
  childrenOff = false,
  children,
}: {
  title: string;
  description: string;
  onDismiss: () => void;
  actions: ReactNode;
  /** The answer that takes the focus on opening when `children` hold controls before it. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** The controls of `children` are off: the part that scrolls takes the keyboard itself, so it can still be scrolled. */
  childrenOff?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <ModalLayer
      role="alertdialog"
      labelledBy={`${id}-title`}
      describedBy={`${id}-description`}
      onDismiss={onDismiss}
      initialFocusRef={initialFocusRef}
      className={`md:p-gutter ${children ? 'on-side:pt-4 short:on-side:pt-2' : ''}`}
    >
      <DialogBox
        id={id}
        title={title}
        description={description}
        asks={Boolean(children)}
        className={
          children
            ? 'max-h-window short:max-h-none md:on-side:max-w-160 short:on-side:max-h-full'
            : ''
        }
      >
        {children ? (
          <div
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={childrenOff ? 0 : undefined}
            className="relative min-h-0 overflow-y-auto overscroll-contain px-5 pt-5 pb-1 focus-visible:focus-ring-inset short:overflow-visible on-side:overflow-y-auto on-side:pt-3"
          >
            {children}
          </div>
        ) : null}
        <div
          className={`flex shrink-0 flex-col gap-2 p-5 md:flex-row ${children ? 'on-side:flex-row on-side:py-3' : ''}`}
        >
          {actions}
        </div>
      </DialogBox>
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
    <ModalLayer
      labelledBy={`${id}-title`}
      onDismiss={onDismiss}
      dismissOnOutside
      fillsPhone
      className="md:p-gutter"
    >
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

// The box a question stands in: a sheet from the bottom on a phone, a window in the middle from md.
function DialogBox({
  id,
  title,
  description,
  asks,
  className,
  children,
}: {
  id: string;
  title: string;
  description: string;
  /** Something to choose stands under its title. */
  asks: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`mt-auto flex w-full flex-col rounded-t-sheet border border-stroke-subtle bg-layer-floating pb-safe-area md:my-auto md:max-w-100 md:rounded-sheet md:pb-0 ${className}`}
    >
      <div className={`flex shrink-0 flex-col gap-1 p-5 pb-0 ${asks ? 'on-side:pt-3' : ''}`}>
        <h2 id={`${id}-title`} className="text-title-3 font-bold">
          {title}
        </h2>
        <p id={`${id}-description`} className="text-body text-fg-muted">
          {description}
        </p>
      </div>
      {children}
    </div>
  );
}
