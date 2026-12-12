'use client';

import { X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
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

// A question over the screen (leaving signup): it is closed by its answers, and Esc is the answer that keeps the
// screen.
export function AuthQuestionDialog({
  title,
  description,
  onDismiss,
  actions,
}: {
  title: string;
  description: string;
  onDismiss: () => void;
  actions: ReactNode;
}) {
  const id = useId();
  return (
    <ModalLayer
      role="alertdialog"
      labelledBy={`${id}-title`}
      describedBy={`${id}-description`}
      onDismiss={onDismiss}
      className="md:p-gutter"
    >
      <DialogBox id={id} title={title} description={description}>
        <div className="flex flex-col gap-2 p-5 md:flex-row">{actions}</div>
      </DialogBox>
    </ModalLayer>
  );
}

// A window to read over the screen (a legal document): the close control in the corner, Esc, a press outside and
// going back close it.
export function AuthReadingDialog({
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
        <div className="flex flex-col gap-5 border-t border-stroke-subtle p-5">{children}</div>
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
  children,
}: DialogBoxProps & { id: string; corner?: ReactNode }) {
  return (
    <div
      className={`mt-auto flex w-full flex-col rounded-t-sheet border border-stroke-subtle bg-layer-floating pb-safe-area md:my-auto md:rounded-sheet md:pb-0 ${wide ? 'md:max-w-160' : 'md:max-w-100'}`}
    >
      <div className={`flex items-start justify-between gap-4 p-5 ${corner ? '' : 'pb-0'}`}>
        <div className="flex min-w-0 flex-col gap-1">
          {eyebrow ? <p className="text-label font-medium text-fg-brand">{eyebrow}</p> : null}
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
