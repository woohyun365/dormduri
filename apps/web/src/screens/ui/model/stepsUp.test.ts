import { describe, expect, it } from 'vitest';
import { stepsUp } from './stepsUp';

const at = (...paths: string[]) => paths.map((path) => `https://dormduri.example${path}`);

describe('stepsUp', () => {
  it('counts the step back to the page above when it is the entry before', () => {
    expect(stepsUp({ entries: at('/me', '/me/profile'), index: 1, target: '/me' })).toBe(1);
  });

  it('finds a page further up through the pages of the trail', () => {
    const entries = at('/settings', '/settings/about', '/settings/about/licenses');
    expect(stepsUp({ entries, index: 2, target: '/settings', between: ['/settings/about'] })).toBe(
      2,
    );
  });

  it('passes the entries of this same page: a window over it, another filter', () => {
    const entries = at('/notices?severity=INFO', '/notices/a', '/notices/a');
    expect(stepsUp({ entries, index: 2, target: '/notices' })).toBe(2);
  });

  it.each([
    ['another page came before', at('/me', '/notifications', '/me/profile'), 2],
    ['this page is the first one', at('/me/profile'), 0],
    ['the page above lies ahead only', at('/me/profile', '/me'), 0],
    ['the browser does not name the entry before', [null, ...at('/me/profile')], 1],
    ['the browser gives no entries', [], -1],
  ])('answers null when %s', (_when, entries, index) => {
    expect(stepsUp({ entries, index, target: '/me' })).toBeNull();
  });

  it('does not pass a page above the target', () => {
    const entries = at('/settings/about', '/settings', '/settings/about/licenses');
    expect(stepsUp({ entries, index: 2, target: '/settings/about' })).toBeNull();
  });
});
