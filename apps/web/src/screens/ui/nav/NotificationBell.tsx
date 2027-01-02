'use client';

import { Bell, X } from 'lucide-react';
import Link from 'next/link';
import {
  use,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { quietButton } from '../controls/buttons';
import { LoadStatus } from '../feedback/LoadStatus';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { BellIcon } from '../shell/ShellIcons';
import { BarIcon, barIcon, type BarIconProps } from './BarIcon';
import { BarIconLink } from './BarIconLink';
import { NotificationWindowContext, type NotificationWindowContent } from './notificationWindow';

// The bell of the service bar. Under lg it goes to the notifications; from lg it opens the newest ones in a window under
// it (Owner 2026-12-28), except on their own page. Both are drawn and the width shows one, so the page the build drew needs
// no second draw.
export function NotificationBell({
  count,
  current,
  look = 'bar',
}: {
  count: number;
  current: boolean;
  look?: BarIconProps['look'];
}) {
  const load = use(NotificationWindowContext);
  const icon = look === 'shell' ? BellIcon : Bell;
  const link = (
    <BarIconLink
      href={servicePaths.notifications}
      label={activityCopy.notifications}
      icon={icon}
      count={count}
      countLabel={activityCopy.unread}
      look={look}
      current={current}
    />
  );
  if (!load || current) return link;
  return (
    <>
      <div className="lg:hidden">{link}</div>
      <BellButton count={count} look={look} icon={icon} load={load} />
    </>
  );
}

// The page stays in reach while the window is open: Esc and the close button give the focus back to the bell, a press
// outside and moving the focus on leave it where the member went. Opening it reads nothing as read, and it adds no entry
// to the history: going back goes to the page before.
function BellButton({
  count,
  look,
  icon,
  load,
}: Pick<BarIconProps, 'look' | 'icon'> & {
  count: number;
  load: () => Promise<NotificationWindowContent>;
}) {
  const windowId = useId();
  const area = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const opened = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<{ Window: NotificationWindowContent } | 'failed' | null>(
    null,
  );

  function getContent() {
    setContent(null);
    load().then(
      (Window) => setContent({ Window }),
      () => setContent('failed'),
    );
  }

  function toggle() {
    if (!open && (content === null || content === 'failed')) getContent();
    setOpen(!open);
  }

  function close() {
    setOpen(false);
    bell.current?.focus();
  }

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) close();
  });
  useEffect(() => {
    if (!open) return;
    opened.current?.focus();
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && !area.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    // Without a next element the focus left the document (another tab or app).
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }

  /** A link that opens its page here closes the window, also when that page is this one; one for a new tab does not. */
  function onLink(event: MouseEvent<HTMLDivElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('a')) close();
  }

  return (
    <div ref={area} onBlur={onBlur} className="relative hidden lg:block">
      <button
        ref={bell}
        type="button"
        aria-expanded={open}
        aria-controls={open ? windowId : undefined}
        onClick={toggle}
        className={barIcon(open)}
      >
        <BarIcon
          label={activityCopy.notifications}
          icon={icon}
          count={count}
          countLabel={activityCopy.unread}
          look={look}
        />
      </button>
      {open ? (
        // The links in it have the keyboard's own press.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
        <div
          ref={opened}
          id={windowId}
          role="dialog"
          aria-label={activityCopy.notifications}
          tabIndex={-1}
          onClick={onLink}
          // Over the notice of a poor connection (ConnectionNotice, z-50), which would cover the last line of a low window.
          className="absolute top-full right-0 z-60 mt-3.5 flex max-h-bar-window w-120 flex-col overflow-hidden rounded-sheet border border-stroke-subtle bg-layer-floating depth-popover focus:outline-none"
        >
          {content === null || content === 'failed' ? (
            <NotificationWindowFrame onClose={close}>
              <div className="px-5 pb-4">
                <LoadStatus
                  status={content === null ? 'loading' : 'unavailable'}
                  copy={activityCopy.window.load}
                  onRetry={() => {
                    // The button that was pressed goes away with the failure.
                    opened.current?.focus();
                    getContent();
                  }}
                />
              </div>
            </NotificationWindowFrame>
          ) : (
            <content.Window onClose={close} />
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The window's title with one action beside it and the close button, its rows, and the way to all of them under a line. */
export function NotificationWindowFrame({
  action,
  onClose,
  children,
}: {
  action?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-1 py-2 pr-2 pl-5">
        <h2 className="flex-1 text-title-3 font-bold">{activityCopy.notifications}</h2>
        {action}
        <button
          type="button"
          onClick={onClose}
          className="inline-flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-brand-weak focus-visible:focus-ring"
        >
          <X aria-hidden="true" className="size-5" />
          <span className="sr-only">{activityCopy.window.close}</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      <div className="shrink-0 border-t border-stroke-subtle p-1">
        <Link
          href={servicePaths.notifications}
          className={`${quietButton} w-full justify-center text-fg-brand`}
        >
          {activityCopy.window.all}
        </Link>
      </div>
    </>
  );
}
