import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  STORY_CHECKED_AT,
  privacyManyVersionsPage,
  privacyPage,
  privacyWithScheduledPage,
} from './__stories__/storyDocuments';
import { LegalDocumentScreen, LegalVersionsScreen } from './index';
import { legalScreenCopy } from './model/legalScreenCopy';

const published = { kind: 'published' } as const;
const all = () => screen.queryByRole('link', { name: /전체 목록 보기/ });
const lines = () =>
  within(screen.getByRole('region', { name: legalScreenCopy.versionsTitle }))
    .getAllByRole('listitem')
    .map((line) => line.textContent);

// Six versions (LB-R6): the end of the document keeps two to four of them, the page of all versions has the rest.
describe('the versions at the end of a document', () => {
  it('shows the version in force and the one before it, and opens all six', () => {
    render(<LegalDocumentScreen page={privacyManyVersionsPage()} source={published} />);
    expect(lines()).toEqual([
      expect.stringMatching(/^지금 적용하는 판2026년 12월 26일부터/),
      expect.stringMatching(/^이전 판2026년 12월 24일 ~ 2026년 12월 25일/),
    ]);
    expect(all()).toHaveAttribute('href', '/privacy/versions');
    expect(all()).toHaveTextContent('6개');
  });

  it('on an earlier version keeps the one in force and that version, each with the one before it', () => {
    render(<LegalDocumentScreen page={privacyManyVersionsPage('2026-12-14')} source={published} />);
    expect(lines()).toEqual([
      expect.stringMatching(/^지금 적용하는 판2026년 12월 26일부터/),
      expect.stringMatching(/^이전 판2026년 12월 24일/),
      expect.stringMatching(/^이전 판2026년 12월 14일.*지금 보는 판/),
      expect.stringMatching(/^이전 판2026년 11월 20일/),
    ]);
  });

  it('puts an announced version on top and has no way to a list that would show nothing more', () => {
    render(<LegalDocumentScreen page={privacyWithScheduledPage} source={published} />);
    expect(lines()).toHaveLength(3);
    expect(lines()[0]).toMatch(/^시행 예정 판/);
    expect(all()).toBeNull();
  });
});

describe('the page of all versions (/privacy/versions)', () => {
  it('numbers every version from the earliest and opens its text and its changes', () => {
    render(<LegalVersionsScreen page={privacyManyVersionsPage()} source={published} />);
    expect(screen.getByRole('heading', { level: 1, name: '판 목록' })).toBeVisible();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      '판',
      '시행 기간',
      '변경 내용',
    ]);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual([
      '6판',
      '5판',
      '4판',
      '3판',
      '2판',
      '1판',
    ]);
    expect(rows[0]).toHaveTextContent('2026년 12월 26일부터지금 적용하는 판');
    expect(rows[5]).toHaveTextContent('2026년 6월 22일 ~ 2026년 11월 19일');

    const hrefOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(hrefOf('6판')).toBe('/privacy');
    expect(hrefOf('5판')).toBe('/privacy?version=2026-12-24');
    expect(hrefOf('5판 변경 내용 보기')).toBe('/privacy?version=2026-12-24#legal-comparison');
    // The first version changed no earlier one.
    expect(within(rows[5] as HTMLElement).getAllByRole('link')).toHaveLength(1);
  });

  it('leads up to its document, which the header marks as the place it belongs to', () => {
    render(<LegalVersionsScreen page={privacyPage} source={published} />);
    const trail = screen.getByRole('navigation', { name: '현재 위치' });
    expect(within(trail).getByRole('link', { name: '개인정보 처리방침' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    const documents = screen.getByRole('navigation', { name: legalScreenCopy.documentNavLabel });
    expect(within(documents).getByRole('link', { current: true })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  it('says when the list is the one this server last kept', () => {
    render(
      <LegalVersionsScreen
        page={privacyManyVersionsPage()}
        source={{ kind: 'last-success', checkedAt: STORY_CHECKED_AT }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('2026년 11월 25일 18:30');
    expect(screen.getAllByRole('row')).toHaveLength(7);
  });
});
