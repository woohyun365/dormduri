'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from './Button';
import { Overlay } from './Overlay';

const UNSAVED = {
  title: '저장하지 않은 변경',
  description: '저장하지 않은 변경이 있습니다. 이 화면을 떠나면 그 변경은 사라집니다.',
  leave: '저장하지 않고 떠나기',
  stay: '닫기',
};

/**
 * Asks before leaving with unsaved changes (design guide ⑤ form): the browser's own question on a reload or a closed
 * tab, and a confirmation before an in-app link. A link the operator confirms opens through the router.
 * A screen that sends instead of saving says so with `copy`.
 */
export function useLeaveGuard(dirty: boolean, copy: typeof UNSAVED = UNSAVED) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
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
      setLeaving(`${url.pathname}${url.search}`);
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty]);
  const dialog = leaving ? (
    <Overlay
      id="unsaved-leave"
      variant="confirm"
      title={copy.title}
      description={copy.description}
      dismissLabel={copy.stay}
      onClose={() => setLeaving(null)}
      footer={
        <Button tone="danger-solid" onClick={() => router.push(leaving as Route)}>
          {copy.leave}
        </Button>
      }
    />
  ) : null;
  return dialog;
}
