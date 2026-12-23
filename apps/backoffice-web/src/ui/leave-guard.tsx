'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Overlay } from './Overlay';

/** What the confirmation says is lost, and the button that leaves anyway. */
export type LeaveWords = {
  readonly title: string;
  readonly description: string;
  readonly leave: string;
  /** The way back, when `닫기` would read like the screen's own action. */
  readonly stay?: string;
};

const UNSAVED: LeaveWords = {
  title: '저장하지 않은 변경',
  description: '저장하지 않은 변경이 있습니다. 이 화면을 떠나면 그 변경은 사라집니다.',
  leave: '저장하지 않고 떠나기',
};

/**
 * Asks before leaving a screen that would lose something (design guide ⑥): the browser's own question on a reload or a
 * closed tab, and a confirmation before an in-app link. A link the operator confirms opens through the router.
 * `ask` brings the same confirmation up for a move that is not a link (a choice in a list).
 */
export function useLeaveQuestion(
  active: boolean,
  words: LeaveWords,
): { readonly dialog: ReactNode; readonly ask: (href: string) => void } {
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // Capture runs before the link's own handler; stopping the click keeps the router from moving.
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === '_blank') return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving(`${url.pathname}${url.search}`);
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
    };
  }, [active]);
  const dialog = leaving ? (
    <Overlay
      id="unsaved-leave"
      variant="confirm"
      title={words.title}
      description={words.description}
      dismissLabel={words.stay}
      onClose={() => setLeaving(null)}
      footer={
        <Button
          tone="danger-solid"
          onClick={() => {
            // The next address may be this same screen with another query, which keeps the component.
            setLeaving(null);
            router.push(leaving as Route);
          }}
        >
          {words.leave}
        </Button>
      }
    />
  ) : null;
  return { dialog, ask: setLeaving };
}

/**
 * Asks before leaving with unsaved changes (design guide ⑤ form). A screen that sends instead of saving says so with
 * `words`.
 */
export function useLeaveGuard(dirty: boolean, words: LeaveWords = UNSAVED): ReactNode {
  return useLeaveQuestion(dirty, words).dialog;
}
