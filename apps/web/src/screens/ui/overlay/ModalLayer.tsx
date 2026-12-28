'use client';

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

// The layer an opened window stands on: the native modal dialog over the dimmed screen, so the browser keeps the
// keyboard inside, makes the page behind inert, answers Esc and gives the focus back to what opened it. It is
// rendered while open. A window that can be long (a document, a list of choices) keeps itself within the layer and
// scrolls its own content under its title and close control; the layer scrolls only what still does not fit, such as a
// question on a very short screen. It stands from the bottom on phones and in the middle from md; the box it holds
// draws that. The room above it is for the press outside; a short screen gives most of it to the window.
export function ModalLayer({
  role,
  labelledBy,
  describedBy,
  onDismiss,
  dismissOnOutside = false,
  initialFocusRef,
  fillsPhone = false,
  className = '',
  children,
}: {
  role?: 'dialog' | 'alertdialog';
  labelledBy: string;
  describedBy?: string;
  /** Esc, the phone's back gesture or, with `dismissOnOutside`, a press on the dimmed screen. */
  onDismiss: () => void;
  dismissOnOutside?: boolean;
  /** What takes the focus on opening instead of the first control. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Takes the whole screen under md: no room is left above for a press outside. */
  fillsPhone?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const page = document.documentElement.style;
    const { overflow, scrollbarGutter } = page;
    dialog.showModal();
    initialFocusRef?.current?.focus();
    page.overflow = 'hidden';
    // The page keeps the room of its scrollbar (globals.css), where a scrollbar takes room: a window that is the whole
    // screen would leave that strip of the page beside it. From md the page stays in view and must not move.
    if (fillsPhone && !window.matchMedia('(min-width: 48rem)').matches)
      page.scrollbarGutter = 'auto';
    return () => {
      page.overflow = overflow;
      page.scrollbarGutter = scrollbarGutter;
      dialog.close();
    };
  }, [initialFocusRef, fillsPhone]);

  return (
    // Keyboard has Esc for the press outside.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      // A browser may close it without asking (a second Esc); the screen's state follows.
      onClose={(event) => {
        if (!event.currentTarget.open) onDismiss();
      }}
      onClick={(event) => {
        if (dismissOnOutside && event.target === event.currentTarget) onDismiss();
      }}
      className={`fixed inset-0 z-50 flex h-full max-h-none w-full max-w-none flex-col items-center overflow-y-auto overscroll-contain bg-media-scrim/60 text-fg-neutral ${fillsPhone ? '' : 'pt-16 short:pt-4'} ${className}`}
    >
      {children}
    </dialog>
  );
}
