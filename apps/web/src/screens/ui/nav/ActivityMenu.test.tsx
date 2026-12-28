import { render, screen, within } from '@testing-library/react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { ActivityMenu } from './ActivityMenu';

const hasPage = (path: string) => existsSync(join(process.cwd(), 'src', 'app', path, 'page.tsx'));

describe('ActivityMenu', () => {
  it('opens the help center, the inquiries and the records, whose pages the app has', () => {
    render(<ActivityMenu current="inquiries" />);
    const links = within(
      screen.getByRole('navigation', { name: activityCopy.menuName }),
    ).getAllByRole('link');
    const paths = links.map((link) => link.getAttribute('href') ?? '');

    expect(paths).toEqual([servicePaths.support, servicePaths.inquiries, servicePaths.records]);
    expect(paths.filter((path) => !hasPage(path))).toEqual([]);
  });

  it('marks the page the member is on, and no other', () => {
    render(<ActivityMenu current="inquiries" />);
    expect(screen.getByRole('link', { current: 'page' })).toHaveAccessibleName(
      activityCopy.inquiries,
    );
  });
});
