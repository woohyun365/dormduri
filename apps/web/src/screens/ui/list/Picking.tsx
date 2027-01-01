'use client';

import { Check } from 'lucide-react';
import { useRef } from 'react';
import { ResultNote } from '@/screens/ui/form';
import { tallDangerButton, titleButton } from '../controls/buttons';
import { BottomAction } from '../frame/BottomAction';
import { pickCopy, type PickUnit } from '../model/pickCopy';
import { QuestionDialog } from '../overlay/Dialogs';

// Picking rows of a list to delete them (Owner 2027-01-01): the title's line turns from '지우기' into '전체 선택' and '취소', a
// round box comes before each row, and the button that deletes them stands at the bottom. It asks once, in one line. The
// controller holds what is picked (hooks/usePicking.ts).

/** What is picked on a list, and what the member does with it. */
export type Picking = {
  /** Null while no rows are being picked. */
  readonly picked: ReadonlySet<string> | null;
  /** Every row the list shows now is picked. */
  readonly all: boolean;
  /** `asking` and `running` have the question open; `failed` says so over the button. */
  readonly state: 'idle' | 'asking' | 'running' | 'failed';
  /** How often rows were deleted: the keyboard goes to the page's title each time, as what it was on is gone. */
  readonly removals: number;
  readonly onStart: () => void;
  readonly onCancel: () => void;
  readonly onPick: (id: string) => void;
  /** Picks every row the list shows now, or none when all of them are. */
  readonly onPickAll: () => void;
  readonly onAsk: () => void;
  readonly onKeep: () => void;
  readonly onConfirm: () => void;
};

/** The box of one row. */
export type RowPick = { readonly checked: boolean; readonly onChange: () => void };

/** A row's box, in the label that is the row. */
export function PickBox({ checked, onChange }: RowPick) {
  return (
    <span className="relative flex size-6.5 shrink-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        // A row the keyboard comes to stands clear of the button held under the list (PickedAction).
        className="peer size-6.5 scroll-my-28 appearance-none rounded-full border border-stroke-neutral bg-layer-default checked:border-brand-solid checked:bg-brand-solid focus-visible:focus-ring"
      />
      <Check
        aria-hidden="true"
        strokeWidth={3}
        className="pointer-events-none invisible absolute inset-0 m-auto size-4 text-fg-on-brand peer-checked:visible"
      />
    </span>
  );
}

/**
 * The actions at the end of the title's line. The first stays one button while its words change, so the keyboard keeps its
 * place on it; cancelling goes back to it.
 */
export function PickButtons({ picked, all, onStart, onCancel, onPickAll }: Picking) {
  const first = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={first}
        type="button"
        onClick={picked ? onPickAll : onStart}
        className={titleButton}
      >
        {!picked ? pickCopy.start : all ? pickCopy.none : pickCopy.all}
      </button>
      {picked ? (
        <button
          type="button"
          onClick={() => {
            first.current?.focus();
            onCancel();
          }}
          className={titleButton}
        >
          {pickCopy.cancel}
        </button>
      ) : null}
    </>
  );
}

// Beside the pane the button ends where the pane does, which is where its list cuts off what is drawn past it.
const ringInside =
  'panes:focus-visible:focus-ring-inset panes:not-aria-disabled:[--band-focus-color:var(--color-fg-on-danger)]';

/**
 * The button that deletes what is picked: under the thumb on a phone, and held at the end of its list from md, unless the
 * screen is too short to spare the room (BottomAction).
 */
export function PickedAction({
  picking: { picked, state, onAsk },
  unit,
  className,
}: {
  picking: Picking;
  unit: PickUnit;
  className: string;
}) {
  if (!picked) return null;
  const none = picked.size === 0;
  return (
    <div
      className={`md:[@media(min-height:37.5rem)]:sticky md:bottom-0 md:z-10 md:bg-layer-plain ${className}`}
    >
      <BottomAction
        note={
          state === 'failed' ? (
            <ResultNote
              tone="danger"
              title={pickCopy.failed.title}
              detail={pickCopy.failed.detail}
            />
          ) : undefined
        }
      >
        <button
          type="button"
          onClick={none ? undefined : onAsk}
          aria-disabled={none ? 'true' : undefined}
          className={`${tallDangerButton} ${ringInside}`}
        >
          {pickCopy.remove(picked.size, unit)}
        </button>
      </BottomAction>
    </div>
  );
}

export function PickedQuestion({ state, onKeep, onConfirm }: Picking) {
  if (state !== 'asking' && state !== 'running') return null;
  return (
    <QuestionDialog
      title={pickCopy.question}
      cancel={pickCopy.cancel}
      confirm={pickCopy.confirm}
      danger
      running={state === 'running' ? pickCopy.removing : null}
      onCancel={onKeep}
      onConfirm={onConfirm}
    />
  );
}
