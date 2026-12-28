import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { privacyManyVersionsPage, privacyWithScheduledPage } from '../__stories__/storyDocuments';
import { toLegalVersionRows } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';
import { VersionPicker } from './VersionPicker';

function show(page = privacyManyVersionsPage('2026-12-14')) {
  render(
    <>
      <VersionPicker
        rows={toLegalVersionRows('PRIVACY_POLICY', page)}
        viewing={page.viewing.versionKey}
        listHref="/privacy/versions"
      />
      <button type="button">밖</button>
    </>,
  );
  const summary = screen.getByText(legalScreenCopy.versionPickerLabel);
  const details = summary.closest('details') as HTMLDetailsElement;
  return { page, details, open: () => fireEvent.click(summary) };
}

// LB-R6: every version can be reached from the document, whichever version is on screen.
describe('VersionPicker', () => {
  it('opens every version by its effective date, newest first, and then the page of all versions', () => {
    const { page, details, open } = show();
    expect(details.open).toBe(false);
    open();
    expect(details.open).toBe(true);
    const links = within(details).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      ...toLegalVersionRows('PRIVACY_POLICY', page).map(({ href }) => href),
      '/privacy/versions',
    ]);
    page.versions.forEach(({ versionKey }, at) => {
      expect(links[at]).toHaveTextContent(formatLegalDate(versionKey));
    });
    expect(links.at(-1)).toHaveAccessibleName(legalScreenCopy.versionListTitle);
    const shown = links.filter((link) => link.hasAttribute('aria-current'));
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveTextContent('2026년 12월 14일');
  });

  it('tells the announced version and the one in force apart', () => {
    const { details, open } = show(privacyWithScheduledPage);
    open();
    const [scheduled, current] = within(details).getAllByRole('link');
    expect(scheduled).toHaveTextContent(legalScreenCopy.versionPickerStatus.scheduled);
    expect(current).toHaveTextContent(legalScreenCopy.versionPickerStatus.current);
  });

  it('closes on Esc with the focus on its date, on a press outside and when the keyboard leaves it', () => {
    const { details, open } = show();
    open();
    const [first] = within(details).getAllByRole('link');
    first?.focus();
    fireEvent.keyDown(first as HTMLElement, { key: 'Escape' });
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')).toHaveFocus();

    open();
    fireEvent.pointerDown(screen.getByRole('button', { name: '밖' }));
    expect(details.open).toBe(false);

    open();
    screen.getByRole('button', { name: '밖' }).focus();
    expect(details.open).toBe(false);
  });
});
