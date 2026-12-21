import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { servicePaths } from '../model/servicePaths';

// Typed routes cannot check the pages that come with later domain PRs, so this list is closed: a page that gets its
// route leaves it, and no service path points at a page missing from the app without this test naming it.
describe('serviceRoute', () => {
  it('names the activity pages that have no route in the app yet, and no other', () => {
    const app = join(process.cwd(), 'src', 'app');
    const missing = Object.entries(servicePaths)
      .filter(([, path]) => !existsSync(join(app, path, 'page.tsx')))
      .map(([page]) => page);

    expect(missing).toEqual(['faq', 'inquiries', 'newInquiry', 'records', 'blocks']);
  });
});
