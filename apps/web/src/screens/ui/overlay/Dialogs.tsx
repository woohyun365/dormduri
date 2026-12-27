'use client';

import { X } from 'lucide-react';
import { useId, type ReactNode, type RefObject } from 'react';
import { ModalLayer } from './ModalLayer';
import { useBackDismiss } from './useBackDismiss';

type DialogBoxProps = {
  title: string;
  eyebrow?: string;
  meta?: string;
  description?: string;
  wide?: boolean;
  children?: ReactNode;
};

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
  children,
}: {
  title: string;
  description: string;
  onDismiss: () => void;
  actions: ReactNode;
  /** The answer that takes the focus on opening when `children` hold controls before it. */
  initialFocusRef?: RefObject<HTMLElement | null>;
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
          <div className="relative min-h-0 overflow-y-auto overscroll-contain px-5 pt-5 pb-1 short:overflow-visible on-side:overflow-y-auto on-side:pt-3">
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

// A window to read over the screen (a legal document): the close control in the corner, Esc, a press outside and
// going back close it. It is never taller than its part of the screen: the text scrolls inside it, under a title and
// a close control that stay. The text takes the keyboard after the close control, so the arrow keys scroll it.
export function ReadingDialog({
  closeLabel,
  onDismiss,
  children,
  ...box
}: DialogBoxProps & { closeLabel: string; onDismiss: () => void }) {
  const id = useId();
  useBackDismiss(onDismiss);
  return (
    <ModalLayer
      labelledBy={`${id}-title`}
      onDismiss={onDismiss}
      dismissOnOutside
      className="md:p-gutter"
    >
      <DialogBox
        id={id}
        {...box}
        className="max-h-window"
        corner={
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onDismiss}
            className="-mt-2 -mr-2 flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        }
      >
        {/* relative: a table's caption for screen readers is placed absolutely and stays in the text's scroll. */}
        <div
          role="region"
          aria-labelledby={`${id}-title`}
          // Safari does not let the keyboard into a scrolled box by itself.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="relative flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain border-t border-stroke-subtle p-5 focus-visible:focus-ring-inset md:rounded-b-sheet"
        >
          {children}
        </div>
      </DialogBox>
    </ModalLayer>
  );
}

function DialogBox({
  id,
  title,
  eyebrow,
  meta,
  description,
  wide = false,
  corner,
  asks = false,
  className = '',
  children,
}: DialogBoxProps & {
  id: string;
  corner?: ReactNode;
  /** A question with something to choose under its title. */
  asks?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`mt-auto flex w-full flex-col rounded-t-sheet border border-stroke-subtle bg-layer-floating pb-safe-area md:my-auto md:rounded-sheet md:pb-0 ${wide ? 'md:max-w-160' : 'md:max-w-100'} ${className}`}
    >
      <div
        className={`flex shrink-0 items-start justify-between gap-4 p-5 ${corner ? 'short:py-3' : 'pb-0'} ${asks ? 'on-side:pt-3' : ''}`}
      >
        <div className="flex min-w-0 flex-col gap-1">
          {/* Heard but not drawn on a short screen: the text below needs the line. */}
          {eyebrow ? (
            <p className="text-label font-medium text-fg-brand short:sr-only">{eyebrow}</p>
          ) : null}
          <h2 id={`${id}-title`} className="text-title-3 font-bold">
            {title}
          </h2>
          {meta ? <p className="text-label text-fg-muted">{meta}</p> : null}
          {description ? (
            <p id={`${id}-description`} className="text-body text-fg-muted">
              {description}
            </p>
          ) : null}
        </div>
        {corner}
      </div>
      {children}
    </div>
  );
}
