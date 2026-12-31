'use client';

import { useRef, useState } from 'react';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  blocksCopy,
  BlocksScreen,
  toBlockRow,
  type BlocksNotice,
  type MoreRead,
} from '@/screens/safety';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { safetyApi } from './api/safetyApi';

const PATH = servicePaths.blocks;

// The block list's controller (/account/blocks): twenty at a time, and one unblocking at a time, whose question
// closes with its result. An unblocked row leaves the list and the focus goes to the page's title, or to why it failed; when it was the last row read, the
// next ones come.
export default function BlocksPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const sendAway = useSendAway(PATH);
  const { state, retry, change, extend, latest } = usePageRead(safetyApi.blocks, {
    keep: { name: 'blocks' },
    when: page.signedIn,
    onRefused: sendAway,
  });
  const [more, setMore] = useState<MoreRead>('idle');
  const [opened, setOpened] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [notice, setNotice] = useState<BlocksNotice | null>(null);
  const { focus, askFocus } = useFocusRequests<'notice' | 'title'>();
  const list = state.status === 'ready' ? state.value : null;
  // The pages asked for, so that none is read twice: an unblocking ends with the list it started from, and the member
  // may have pressed 더 보기 meanwhile. A read that failed can be asked again.
  const asked = useRef(new Set<string>());
  const running = useRef(0);

  async function readMore() {
    running.current += 1;
    setMore('pending');
    const came = await readNext();
    running.current -= 1;
    if (came === 'failed') setMore('failed');
    else if (came === 'idle' && running.current === 0) setMore('idle');
  }

  /** What the next page came to: read, failed, or refused so that the member is on the way elsewhere. */
  async function readNext(): Promise<'idle' | 'failed' | 'leaving'> {
    const read = await latest();
    if (!read) return 'failed';
    const cursor = read.pageInfo.nextCursor;
    if (cursor === null || asked.current.has(cursor)) return 'idle';
    asked.current.add(cursor);
    const answer = await safetyApi.moreBlocks(cursor).catch(() => null);
    if (answer?.ok) {
      const { items, pageInfo } = answer.data;
      extend((shown) => ({ ...shown, items: [...shown.items, ...items], pageInfo }));
      return 'idle';
    }
    asked.current.delete(cursor);
    return answer && sendAway(answer) ? 'leaving' : 'failed';
  }

  async function unblock(id: string) {
    const block = list?.items.find((item) => item.id === id);
    if (!block || ending !== null) return;
    setEnding(id);
    setNotice(null);
    const answer = await safetyApi.unblock(block.blockedUserId).catch(() => null);
    if (answer && !answer.ok && sendAway(answer)) return;
    setEnding(null);
    setOpened((current) => (current === id ? null : current));
    if (answer?.ok) {
      change((read) => ({ ...read, items: read.items.filter((item) => item.id !== id) }));
      sayDone(blocksCopy.unblocked(block.displayName ?? blocksCopy.unknown));
      if (list?.items.length === 1) void readMore();
      askFocus('title');
      return;
    }
    setNotice({ kind: answer ? 'failed' : 'network', id });
    askFocus('notice');
  }

  return (
    <GatedPage page={page}>
      <BlocksScreen
        blocks={readAs(state, ({ items, pageInfo }) => ({
          rows: items.map(toBlockRow),
          hasMore: pageInfo.nextCursor !== null,
        }))}
        unreadCount={unreadCount}
        opened={opened}
        ending={ending}
        notice={notice}
        focus={focus}
        more={more}
        onOpen={(id) => {
          setNotice(null);
          setOpened(id);
        }}
        onClose={() => setOpened(null)}
        onConfirm={(id) => void unblock(id)}
        onMore={() => void readMore()}
        onRetry={() => {
          setMore((at) => (at === 'failed' ? 'idle' : at));
          retry();
        }}
      />
    </GatedPage>
  );
}
