import { describe, expect, it, vi } from 'vitest';
import { removeInParts } from './removeInParts';

const done = { ok: true as const, data: {} };
const refusal = { ok: false as const, status: 409 };

describe('removeInParts', () => {
  it('sends no more in a call than the service takes, a call at a time', async () => {
    const answers: (() => void)[] = [];
    const remove = vi.fn(
      () => new Promise<typeof done>((resolve) => answers.push(() => resolve(done))),
    );
    const all = removeInParts(['a', 'b', 'c', 'd', 'e'], 2, remove);
    for (const part of [['a', 'b'], ['c', 'd'], ['e']]) {
      await vi.waitFor(() => expect(remove).toHaveBeenLastCalledWith(part));
      expect(remove).toHaveBeenCalledTimes(answers.length);
      answers.at(-1)?.();
    }
    await expect(all).resolves.toEqual({ removed: ['a', 'b', 'c', 'd', 'e'] });
    expect(remove).toHaveBeenCalledTimes(3);
  });

  it('stops at the part that is refused and says what was deleted before it', async () => {
    const remove = vi.fn().mockResolvedValueOnce(done).mockResolvedValueOnce(refusal);
    await expect(removeInParts(['a', 'b', 'c', 'd', 'e'], 2, remove)).resolves.toEqual({
      removed: ['a', 'b'],
      refusal,
    });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('has no refusal to tell when the service was not reached', async () => {
    const remove = vi.fn().mockRejectedValue(new TypeError('offline'));
    await expect(removeInParts(['a'], 2, remove)).resolves.toEqual({ removed: [] });
  });
});
