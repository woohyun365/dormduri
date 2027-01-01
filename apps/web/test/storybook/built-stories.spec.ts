import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtStories } from '../../e2e/storybook/built-stories';

const story = {
  id: 'a-page--default',
  title: 'A/Page',
  name: 'default',
  importPath: './src/a.stories.tsx',
  type: 'story',
};

describe('the stories of the Storybook build', () => {
  let root = '';
  const put = (path: string, minute: number, text = '') => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    const at = new Date(Date.UTC(2026, 0, 1, 0, minute));
    utimesSync(file, at, at);
  };

  beforeEach(() => {
    vi.stubEnv('CI', '');
    root = mkdtempSync(join(tmpdir(), 'built-stories-'));
    put('src/a.stories.tsx', 1);
    put('.storybook/preview.tsx', 1);
    put('storybook-static/index.json', 2, JSON.stringify({ entries: { [story.id]: story } }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it('are read from a build newer than the source', () => {
    expect(builtStories(root)).toEqual([story]);
  });

  it.each(['src/deep/b.tsx', '.storybook/main.ts'])('are refused once %s changed', (path) => {
    put(path, 3);
    expect(() => builtStories(root)).toThrow(/older than .*Build it first/u);
  });

  it('are not refused for a test or a document, which are not built', () => {
    put('src/a.test.tsx', 3);
    put('src/README.md', 3);
    expect(builtStories(root)).toEqual([story]);
  });

  it('are refused once the file of one is gone', () => {
    rmSync(join(root, 'src/a.stories.tsx'));
    expect(() => builtStories(root)).toThrow(/still has .*Build it first/u);
  });

  it('are asked for when nothing was built', () => {
    rmSync(join(root, 'storybook-static'), { recursive: true });
    expect(() => builtStories(root)).toThrow(/no Storybook build/u);
  });

  it('are taken as they are in CI, which builds right before', () => {
    put('src/deep/b.tsx', 3);
    vi.stubEnv('CI', 'true');
    expect(builtStories(root)).toEqual([story]);
  });
});
