'use client';

import { useState } from 'react';
import type { Picking } from '@/screens/ui/list';

/**
 * What became of a delete: done, not done because the service said no or was not reached, or refused so that the member is on
 * the way to another page.
 */
export type Removal = 'done' | 'refused' | 'unreached' | 'leaving';

// Picking rows of a list to delete them (screens/ui/list/Picking.tsx). `listed` is what the list shows now: a row that left
// it is not picked any more, and a list without rows ends the picking. What could not be deleted stays picked.
export function usePicking(
  listed: readonly string[],
  remove: (ids: readonly string[]) => Promise<Removal>,
): Picking {
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const [state, setState] = useState<Picking['state']>('idle');
  const [removals, setRemovals] = useState(0);
  if (chosen && listed.length === 0 && state !== 'running') {
    setChosen(null);
    setState('idle');
  }
  const ids = chosen ? listed.filter((id) => chosen.has(id)) : [];
  const all = listed.length > 0 && ids.length === listed.length;

  const choose = (next: ReadonlySet<string> | null) => {
    setChosen(next);
    setState('idle');
  };

  async function confirm() {
    if (state !== 'asking') return;
    // What was picked may have left the list while the question stood.
    if (ids.length === 0) return setState('idle');
    setState('running');
    const removal = await remove(ids);
    if (removal === 'leaving') return;
    if (removal !== 'done') return setState(removal);
    choose(null);
    setRemovals((count) => count + 1);
  }

  return {
    picked: chosen && new Set(ids),
    all,
    state,
    removals,
    onStart: () => choose(new Set()),
    onCancel: () => choose(null),
    onPick: (id) =>
      choose(new Set(ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id])),
    onPickAll: () => choose(new Set(all ? [] : listed)),
    onAsk: () => setState('asking'),
    onKeep: () => setState('idle'),
    onConfirm: () => void confirm(),
  };
}
