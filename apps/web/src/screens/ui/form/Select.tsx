'use client';

import { Check, ChevronDown, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { barRoom } from '../frame/barRoom';
import { ModalLayer, useBackDismiss, windowBox } from '../overlay';
import type { Choice } from './ChoiceGroup';
import { FieldError } from './FieldError';
import { fieldEdge, fieldLooks, lineEdge } from './FormField';
import { listKeyMove, placeList, type ListPlace } from './selectList';

// The drawn select (Owner 2026-12-09, instead of the device's own picker): a field that opens a list of choices, in a
// window in the middle of a phone's screen (Owner 2026-12-29) and beside the field from md. The field is a combobox with a
// list popup: the arrow keys, Home and End move over the choices, Enter or Space picks, Esc, a press outside and going back
// close it with the choice as it was. From md the focus stays on the field; the window takes it, and gives it back.
const field = {
  box: 'flex min-h-control w-full min-w-0 items-center justify-between gap-3 rounded-control border bg-layer-default px-3 text-left text-body focus-visible:focus-ring focus-visible:outline-offset-0',
  line: `flex items-center justify-between gap-3 text-left ${fieldLooks.line}`,
  // A row of its own among the rows of a question (the college and the birth year), as tall as a row of the campuses.
  row: 'flex min-h-16 airy:min-h-17.75 w-full min-w-0 items-center justify-between gap-3 border-b text-left text-title-3 font-semibold',
  // The words of what the page shows, as large as a title, with the arrow after them (the topics of the help center).
  title:
    'flex min-h-target-primary max-w-full items-center gap-1.5 rounded-control text-left text-title-2 font-extrabold focus-visible:focus-ring',
  // The words of what the page shows at the end of a line of tabs (the year of the records). The room at their sides keeps
  // the focus ring off them and moves nothing.
  words:
    '-mx-2 flex min-h-target-primary items-center gap-1 rounded-control px-2 text-left text-body-sm font-semibold focus-visible:focus-ring',
};
const chevrons = {
  box: 'size-4 text-fg-muted',
  line: 'size-6 text-fg-muted',
  row: 'size-5.5 text-fg-subtle-large',
  title: 'size-5.5 text-fg-quiet',
  words: 'size-4',
};
// The list under words alone ends where their line does, with a width of its own.
const listSides = {
  box: 'inset-x-0',
  line: 'inset-x-0',
  row: 'inset-x-0',
  title: 'inset-x-0',
  words: 'right-0 w-58 panes:-right-3',
};
const fieldEdges = {
  box: { ...fieldEdge, opened: 'border-stroke-focus' },
  line: { ...lineEdge, opened: 'border-stroke-focus outline-hidden' },
  row: {
    normal: 'border-stroke-subtle focus-visible:focus-ring',
    opened: 'border-stroke-focus outline-hidden',
    invalid: lineEdge.invalid,
  },
  title: { normal: '', opened: '', invalid: '' },
  words: { normal: '', opened: '', invalid: '' },
};
// An invalid line looks the same with the focus and has no text cursor, so for the keyboard its arrow says the place.
const invalidArrow = 'group-focus-visible/select:text-fg-danger';
// The words while nothing is picked, as faint as the hint inside a field of the same letter size.
const unpickedWords = {
  box: 'text-fg-subtle',
  line: 'font-medium text-fg-subtle-large',
  row: 'font-medium text-fg-subtle',
  title: 'font-medium text-fg-subtle-large',
  words: 'font-medium text-fg-subtle',
};

type ListProps<Value extends string> = {
  id: string;
  labelledBy: string;
  options: readonly Choice<Value>[];
  value: Value | null;
  active: number;
  /** The keys were used, so the choice they are on shows it. */
  keyed: boolean;
  onPick: (at: number) => void;
};

export function Select<Value extends string>({
  label,
  placeholder,
  windowTitle,
  closeLabel,
  hint,
  readHint,
  error,
  options,
  value,
  onChange,
  disabled = false,
  fieldRef,
  look = 'box',
  labelHidden = false,
  unlisted,
}: {
  label: string;
  placeholder: string;
  /** The title of the window a phone opens. */
  windowTitle: string;
  closeLabel: string;
  hint?: ReactNode;
  /** What the list itself shows to the eye, said to a screen reader before the list opens. */
  readHint?: string;
  error?: string;
  options: readonly Choice<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
  disabled?: boolean;
  fieldRef?: Ref<HTMLButtonElement>;
  look?: keyof typeof field;
  /** The page's title names the field to the eye; a screen reader still hears the label. */
  labelHidden?: boolean;
  /** The words of a value that is no longer among the options (a college closed to new picks). */
  unlisted?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  useImperativeHandle(fieldRef, () => buttonRef.current as HTMLButtonElement, []);
  const [opened, setOpened] = useState<'window' | 'list' | null>(null);
  const [active, setActive] = useState(0);
  // The line on the choice the keys are on is for who uses them: a press opens the list without it, as with any control.
  const [keyed, setKeyed] = useState(false);
  const picked = options.findIndex((option) => option.value === value);
  const description = [
    error ? `${id}-error` : null,
    hint ? `${id}-hint` : null,
    readHint ? `${id}-read` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const close = useCallback(() => setOpened(null), []);
  const open = (byKey: boolean) => {
    setKeyed(byKey);
    setActive(Math.max(picked, 0));
    // Safari does not focus a pressed button, and the keys of the list beside the field come to the field.
    buttonRef.current?.focus();
    setOpened(window.matchMedia('(min-width: 48rem)').matches ? 'list' : 'window');
  };
  const pick = (at: number) => {
    const option = options[at];
    if (option) onChange(option.value);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (opened === null) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        open(true);
      }
      return;
    }
    if (event.key === 'Tab' || event.key === 'Escape') {
      // Tab goes on to the next control; Esc here is the list's alone.
      if (event.key === 'Escape') event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick(active);
      return;
    }
    const next = listKeyMove(event.key, active, options.length);
    if (next === null) return;
    event.preventDefault();
    setKeyed(true);
    setActive(next);
  };

  const list = {
    id: listId,
    options,
    value,
    active,
    keyed,
    onPick: pick,
  };

  return (
    <div className="flex flex-col gap-2">
      <label
        id={labelId}
        htmlFor={id}
        className={labelHidden ? 'sr-only' : 'text-body-sm font-semibold'}
      >
        {label}
      </label>
      <div className="relative">
        <button
          ref={buttonRef}
          id={id}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={opened !== null}
          aria-controls={opened !== null ? listId : undefined}
          aria-activedescendant={opened === 'list' ? optionId(listId, active) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={description || undefined}
          disabled={disabled}
          // A press by Enter or Space counts no clicks.
          onClick={(event) => (opened === null ? open(event.detail === 0) : close())}
          onKeyDown={onKeyDown}
          className={`group/select ${field[look]} ${fieldEdges[look][error ? 'invalid' : opened !== null ? 'opened' : 'normal']} text-fg-neutral disabled:text-fg-muted`}
        >
          {options[picked]?.label ?? unlisted ?? (
            <span className={unpickedWords[look]}>{placeholder}</span>
          )}
          <ChevronDown
            aria-hidden="true"
            strokeWidth={look === 'words' ? 2.2 : undefined}
            className={`${chevrons[look]} ${error && (look === 'line' || look === 'row') ? invalidArrow : ''} shrink-0 ${opened !== null ? 'rotate-180' : ''}`}
          />
        </button>
        {opened === 'list' ? (
          <SelectList
            {...list}
            labelledBy={labelId}
            sides={listSides[look]}
            fieldRef={buttonRef}
            onDismiss={close}
          />
        ) : null}
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      {hint ? (
        <p id={`${id}-hint`} className="text-body-sm text-fg-quiet">
          {hint}
        </p>
      ) : null}
      {readHint ? (
        <p id={`${id}-read`} className="sr-only">
          {readHint}
        </p>
      ) : null}
      {opened === 'window' ? (
        <SelectWindow
          {...list}
          title={windowTitle}
          closeLabel={closeLabel}
          onDismiss={close}
          onKeyDown={onKeyDown}
        />
      ) : null}
    </div>
  );
}

function optionId(listId: string, at: number): string {
  return `${listId}-${at}`;
}

/** What of the window shows a list beside the field: under the page's bar, and inside every part that cuts off what leaves it. */
function seenIn(field: HTMLElement | null): { top: number; bottom: number } {
  let top = barRoom();
  let bottom = window.innerHeight;
  for (let part = field?.parentElement; part && part !== document.body; part = part.parentElement) {
    if (!/auto|scroll|hidden|clip/u.test(getComputedStyle(part).overflowY)) continue;
    const box = part.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return { top, bottom };
}

// The choices, a row each without a box: the one the keyboard is on has the focus's line within its row, the picked one the
// brand's color, a heavier name and a check. Presses are read on the list, so a choice is not a control of its own.
function Options<Value extends string>({
  id,
  labelledBy,
  options,
  value,
  active,
  keyed,
  onPick,
  listRef,
  row,
  takesFocus = false,
  onKeyDown,
  onScroll,
  className,
  style,
}: ListProps<Value> & {
  listRef: RefObject<HTMLUListElement | null>;
  /** The size of a row and the room at its sides. */
  row: string;
  /** The window's list holds the focus and reads the keys; the one beside the field leaves both to the field. */
  takesFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  onScroll?: () => void;
  className: string;
  style?: CSSProperties;
}) {
  // The choice the keyboard is on stays in view inside the list; the page itself does not scroll.
  useLayoutEffect(() => {
    const list = listRef.current;
    const option = list?.children[active];
    if (!list || !(option instanceof HTMLElement)) return;
    if (active === list.children.length - 1) {
      // The end of the list with the room under its last choice, so nothing says that more follows.
      list.scrollTop = list.scrollHeight;
      return;
    }
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    // Over the part of the window's list that fades while more follows (its scroll padding).
    const inView =
      list.clientHeight - (parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0);
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + inView) list.scrollTop = bottom - inView;
  }, [active, listRef, style]);

  const onClick = (event: MouseEvent<HTMLUListElement>) => {
    const option = (event.target as Element).closest('[role="option"]');
    const at = option ? Array.from(event.currentTarget.children).indexOf(option) : -1;
    if (at >= 0) onPick(at);
  };

  return (
    <ul
      ref={listRef}
      id={id}
      role="listbox"
      aria-labelledby={labelledBy}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onScroll={onScroll}
      {...(takesFocus
        ? { tabIndex: 0, 'aria-activedescendant': optionId(id, active) }
        : // The field keeps the focus while the list beside it is used with a pointer.
          { tabIndex: -1, onMouseDown: (event: MouseEvent) => event.preventDefault() })}
      style={style}
      className={`flex flex-col overflow-y-auto focus:outline-none ${className}`}
    >
      {options.map((option, at) => {
        const selected = option.value === value;
        return (
          <li
            key={option.value}
            id={optionId(id, at)}
            role="option"
            aria-selected={selected}
            className={`flex shrink-0 cursor-pointer items-center justify-between gap-3 text-body hover:bg-control-fill ${row} ${keyed && at === active ? 'focus-ring-inset' : ''} ${selected ? 'font-bold text-fg-brand' : 'font-medium text-fg-neutral'}`}
          >
            {option.label}
            {selected ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
          </li>
        );
      })}
    </ul>
  );
}

// The list beside the field from md: under it, or above it when there is less room under it than the list needs and
// more above. It is never taller than the room on its side (a phone on its side) nor than LIST_MAX_HEIGHT (five
// choices and half of the sixth, so a longer list shows that it goes on), so it does not cover a choice of another
// field by its edge. The room is read when it opens and again while the page scrolls or the window changes. Inside a part
// of the page that scrolls (a list beside what it opens) it is the room in that part, which would cut the list off.
function SelectList<Value extends string>({
  sides,
  fieldRef,
  onDismiss,
  ...list
}: ListProps<Value> & {
  /** Where its sides stand under the field. */
  sides: string;
  fieldRef: RefObject<HTMLButtonElement | null>;
  onDismiss: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState<ListPlace | null>(null);
  useBackDismiss(onDismiss);

  useLayoutEffect(() => {
    const measure = () => {
      const box = fieldRef.current?.getBoundingClientRect();
      const element = listRef.current;
      if (!box || !element) return;
      const edges = element.offsetHeight - element.clientHeight;
      const seen = seenIn(fieldRef.current);
      const next = placeList({
        fieldTop: box.top,
        fieldBottom: box.bottom,
        viewportHeight: seen.bottom,
        contentHeight: element.scrollHeight + edges,
        coveredTop: seen.top,
      });
      setPlace((current) =>
        current?.above === next.above && current.maxHeight === next.maxHeight ? current : next,
      );
    };
    measure();
    // Also the scroll of a part of the page, which does not come up to the window.
    window.addEventListener('scroll', measure, { passive: true, capture: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure, { capture: true });
      window.removeEventListener('resize', measure);
    };
  }, [fieldRef]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (listRef.current?.contains(target) || fieldRef.current?.contains(target)) return;
      onDismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [fieldRef, onDismiss]);

  return (
    <Options
      {...list}
      listRef={listRef}
      row="min-h-target-primary rounded-control px-3"
      // A measured length: the room the window leaves on that side of the field.
      style={place ? { maxHeight: place.maxHeight } : undefined}
      className={`absolute ${sides} z-20 gap-0.5 rounded-sheet border border-stroke-subtle bg-layer-floating on-floating p-1.5 depth-popover ${place?.above ? 'bottom-full mb-1' : 'top-full mt-1'}`}
    />
  );
}

// The window a phone held upright opens in the middle of its screen, with the field's name as its title and a close control.
// Only the choices scroll: while more follow, the last row in view shows half and fades, and at the end the last one is whole.
function SelectWindow<Value extends string>({
  title,
  closeLabel,
  onDismiss,
  onKeyDown,
  ...list
}: Omit<ListProps<Value>, 'labelledBy'> & {
  title: string;
  closeLabel: string;
  onDismiss: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const titleId = `${list.id}-title`;
  const [more, setMore] = useState(false);
  const readMore = useCallback(() => {
    const box = listRef.current;
    if (box) setMore(box.scrollTop + box.clientHeight < box.scrollHeight - 1);
  }, []);
  useBackDismiss(onDismiss);

  useLayoutEffect(() => {
    readMore();
    window.addEventListener('resize', readMore);
    return () => window.removeEventListener('resize', readMore);
  }, [readMore]);

  // Turning the phone on its side leaves the window's width: the list beside the field is the one to open there.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 48rem)');
    wide.addEventListener('change', onDismiss);
    return () => wide.removeEventListener('change', onDismiss);
  }, [onDismiss]);

  return (
    <ModalLayer
      labelledBy={titleId}
      onDismiss={onDismiss}
      dismissOnOutside
      initialFocusRef={listRef}
    >
      <div className={`${windowBox} shrink-0`}>
        <div className="flex min-h-18 shrink-0 items-center justify-between gap-4 pt-2.5 pr-4 pl-6">
          <h2 id={titleId} className="text-title-3 font-bold">
            {title}
          </h2>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onDismiss}
            className="flex size-target-primary items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <Options
          {...list}
          labelledBy={titleId}
          listRef={listRef}
          takesFocus
          // Esc and Tab belong to the dialog here: Esc closes it, Tab goes to the close control.
          onKeyDown={(event) => {
            if (event.key !== 'Escape' && event.key !== 'Tab') onKeyDown(event);
          }}
          onScroll={readMore}
          row="min-h-12.5 px-6"
          className={`choice-window-list relative min-h-0 pb-3 ${more ? 'fade-more' : ''}`}
        />
      </div>
    </ModalLayer>
  );
}
