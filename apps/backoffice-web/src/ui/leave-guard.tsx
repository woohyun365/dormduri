'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from './Button';
import { Overlay } from './Overlay';

const UNSAVED = {
  title: '저장하지 않은 변경',
  description: '저장하지 않은 변경이 있습니다. 이 화면을 떠나면 그 변경은 사라집니다.',
  leave: '저장하지 않고 떠나기',
  stay: '닫기',
};

/** Where the operator was going when the confirmation opened: a link of the app, or an entry of the browser's history. */
type Destination = { readonly href: string } | { readonly historyKey: string };

/**
 * Asks before leaving with unsaved changes (design guide ⑤ form): the browser's own question on a reload or a closed
 * tab, and a confirmation before an in-app link or the browser's back and forward. What the operator confirms goes on
 * to where it was going. The browser lets a page stop a back only once between two actions of the operator, and a
 * browser without the Navigation API does not ask on back. A screen that sends instead of saving says so with `copy`.
 */
export function useLeaveGuard(dirty: boolean, copy: typeof UNSAVED = UNSAVED) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<Destination | null>(null);
  const confirmed = useRef(false);
  useEffect(() => {
    if (!dirty) return;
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
      setLeaving({ href: `${url.pathname}${url.search}` });
    };
    const navigate = (event: NavigateEvent) => {
      // An entry of an earlier document unloads this page, which the browser's own question covers.
      if (event.navigationType !== 'traverse' || !event.destination.sameDocument) return;
      if (confirmed.current || !event.cancelable) return;
      event.preventDefault();
      setLeaving({ historyKey: event.destination.key });
    };
    const history = 'navigation' in window ? window.navigation : null;
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    history?.addEventListener('navigate', navigate);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
      history?.removeEventListener('navigate', navigate);
    };
  }, [dirty]);

  function leave(destination: Destination) {
    if ('href' in destination) {
      router.push(destination.href as Route);
      return;
    }
    confirmed.current = true;
    const { committed, finished } = window.navigation.traverseTo(destination.historyKey);
    // A move that did not happen leaves the page as it was, and the next one asks again.
    committed?.catch(() => {
      confirmed.current = false;
    });
    finished?.catch(() => undefined);
  }

  const dialog = leaving ? (
    <Overlay
      id="unsaved-leave"
      variant="confirm"
      title={copy.title}
      description={copy.description}
      dismissLabel={copy.stay}
      onClose={() => setLeaving(null)}
      footer={
        <Button tone="danger-solid" onClick={() => leave(leaving)}>
          {copy.leave}
        </Button>
      }
    />
  ) : null;
  return dialog;
}
