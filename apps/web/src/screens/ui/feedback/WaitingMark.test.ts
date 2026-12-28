import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// A list that may turn out empty is left blank while it is read (fe.ds.loading-skeleton, Owner 2026-12-28): bars of rows
// turning into a dashed box with other words is what this keeps out. A screen that draws both is named here with the reason.
const screens = join(import.meta.dirname, '../..');
const ROWS = /<(?:[A-Z]\w*)?Skeleton\b|<BlankRow\b/;
const BOTH: Record<string, string> = {
  'notices/components/NoticeDetailScreen.tsx':
    'one notice: the empty state is a notice that is gone',
  'safety/components/RecordParts.tsx': 'one record: the empty state is a record that is gone',
  'safety/components/RecordsScreen.tsx':
    'the rows of a season are never none and their number is known; the list of seasons waits blank',
  'support/components/FaqScreen.tsx': 'the questions are the same for everyone and never none',
  'support/components/InquiryDetailScreen.tsx':
    'one inquiry: the empty state is an inquiry that is gone',
  'support/components/SupportHomeScreen.tsx':
    'the questions are never none; the inquiries under them wait blank',
};

const sources = readdirSync(screens, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /(?<!\.test|\.stories)\.tsx$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .map((path) => ({ path: relative(screens, path), code: readFileSync(path, 'utf8') }));

describe('a list that may turn out empty', () => {
  it('has no rows drawn in its place while it is read', () => {
    const both = sources.filter(({ code }) => code.includes('<EmptyState') && ROWS.test(code));
    expect(both.map(({ path }) => path).sort()).toEqual(Object.keys(BOTH).sort());
  });

  it.each([
    'notices/components/NoticesScreen.tsx',
    'notifications/components/NotificationsScreen.tsx',
    'safety/components/BlocksScreen.tsx',
    'safety/components/RecordsScreen.tsx',
    'support/components/InquiriesScreen.tsx',
    'support/components/SupportHomeScreen.tsx',
  ])('%s shows the waiting mark there', (path) => {
    expect(sources.find((source) => source.path === path)?.code).toContain('<WaitingMark />');
  });
});
