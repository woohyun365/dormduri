import { render, screen } from '@testing-library/react';
import type { Route } from 'next';
import { describe, expect, it } from 'vitest';
import { shellCopy } from '../model/shellCopy';
import { InsideBar } from './InsideBar';

describe('InsideBar', () => {
  it('names the page, leads back to the one it was opened from and holds what the page does', () => {
    render(
      <InsideBar
        back={'/a' as Route}
        title="차단하거나 숨긴 사람"
        end={<button type="button">더 보기</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('차단하거나 숨긴 사람');
    expect(screen.getByRole('link', { name: shellCopy.back })).toHaveAttribute('href', '/a');
    expect(screen.getByRole('button', { name: '더 보기' })).toBeVisible();
  });
});
