import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type StoryEntry = {
  readonly id: string;
  readonly title: string;
  readonly name: string;
  readonly importPath: string;
  readonly type: 'story' | 'docs';
  readonly tags?: readonly string[];
};

/** A file the build is made from that changed after it, or null. Tests and documents are not built. */
export function changedAfter(built: number, folders: readonly string[]): string | null {
  for (const folder of folders) {
    for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || /\.(?:test|spec)\.|\.md$/u.test(file.name)) continue;
      const path = join(file.parentPath, file.name);
      if (statSync(path).mtimeMs > built) return path;
    }
  }
  return null;
}

/**
 * Every story of the static build these checks open. A build left from before the source changed has other pages than the
 * checks expect and fails them for no fault of the source, so it is refused with what to do. CI builds right before, and
 * may take the build from a cache whose files are older than the checkout.
 */
export function builtStories(root = process.cwd()): StoryEntry[] {
  const index = resolve(root, 'storybook-static/index.json');
  const again = 'Build it first: pnpm --dir apps/web ci:storybook:build';
  const built = statSync(index, { throwIfNoEntry: false });
  if (!built) throw new Error(`There is no Storybook build. ${again}`);
  const changed = process.env.CI
    ? null
    : changedAfter(built.mtimeMs, [resolve(root, 'src'), resolve(root, '.storybook')]);
  if (changed) throw new Error(`The Storybook build is older than ${changed}. ${again}`);
  const { entries } = JSON.parse(readFileSync(index, 'utf8')) as {
    entries: Record<string, StoryEntry>;
  };
  const stories = Object.values(entries);
  const gone = process.env.CI
    ? undefined
    : stories.find(({ importPath }) => !existsSync(resolve(root, importPath)));
  if (gone) throw new Error(`The Storybook build still has ${gone.importPath}. ${again}`);
  return stories;
}
