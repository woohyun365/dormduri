import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOADING_QUIET_MS } from '@/screens/ui/model/loadState';

// What counts as a quick read is one value (fe.ds.loading-skeleton, Owner 2026-12-26): the bars and the dimming of the list
// before wait as long as the screen reader's line does, and a page moves only through afterSkeleton, which asks whether a
// bar has been seen.
const src = join(import.meta.dirname, '../..');
const css = readFileSync(join(src, 'styles/tokens/utilities.css'), 'utf8');
const rule = (start: string) => {
  const from = css.indexOf(start);
  if (from < 0) throw new Error(`no ${start}`);
  return css.slice(from, css.indexOf('\n}', from));
};

describe('the wait of a quick read', () => {
  it('is the same for what is drawn and for what a screen reader hears', () => {
    expect(css.match(/--loading-quiet:[^;]*/g)).toEqual([`--loading-quiet: ${LOADING_QUIET_MS}ms`]);
  });

  it.each([
    ['the bars and spots', '[data-skeleton] {', 3],
    ['the mark of a list that may be empty', "[data-skeleton='ring'] {", 2],
    ['the list before', '@utility dim-late {', 1],
  ])('is what %s wait', (_what, start, times) => {
    expect(rule(start).match(/var\(--loading-quiet\)/g)).toHaveLength(times);
    expect(rule(start)).not.toMatch(/\d+ms/);
  });

  it('is asked before every fade: only afterSkeleton starts one', () => {
    const starters = readdirSync(src, { recursive: true, withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name),
      )
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => /startViewTransition/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(src, path));
    expect(starters).toEqual(['hooks/skeletonRest.ts']);
  });
});
