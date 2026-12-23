import { render, screen, within } from '@testing-library/react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { ActivityMenu, type MenuPage } from './ActivityMenu';

const every = {
  notifications: true,
  notices: true,
  support: true,
  records: true,
  blocks: true,
} satisfies Record<MenuPage, true>;
const hasPage = (path: string) => existsSync(join(process.cwd(), 'src', 'app', path, 'page.tsx'));

describe('ActivityMenu', () => {
  it('opens each activity page the app has, and none it does not have', () => {
    render(<ActivityMenu current="notices" />);
    const links = within(
      screen.getByRole('navigation', { name: activityCopy.menuName }),
    ).getAllByRole('link');

    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      (Object.keys(every) as MenuPage[]).map((page) => servicePaths[page]).filter(hasPage),
    );
  });

  it('draws the heading of a group only with a page in it', () => {
    render(<ActivityMenu current="notices" />);
    const safety = [servicePaths.records, servicePaths.blocks].some(hasPage);

    expect(screen.getByText(activityCopy.heading)).toBeInTheDocument();
    expect(screen.queryAllByText(activityCopy.safetyHeading)).toHaveLength(safety ? 1 : 0);
  });
});
