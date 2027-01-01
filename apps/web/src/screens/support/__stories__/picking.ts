import type { Picking } from '@/screens/ui/list';

const noop = () => undefined;
/** The picking as a screen is given it, with these rows picked. */
export const picking = (
  ids: readonly string[] | null,
  state: Picking['state'] = 'idle',
): Picking => ({
  picked: ids && new Set(ids),
  all: ids?.length === 3,
  state,
  removals: 0,
  onStart: noop,
  onCancel: noop,
  onPick: noop,
  onPickAll: noop,
  onAsk: noop,
  onKeep: noop,
  onConfirm: noop,
});
