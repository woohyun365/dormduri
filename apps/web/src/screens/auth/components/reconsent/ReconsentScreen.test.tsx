import type { LegalPendingConsent } from '@repo/legal-contract';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { legalDocumentWindowCopy } from '../../model/frameCopy';
import { reconsentCopy } from '../../model/reconsentCopy';
import { ReconsentScreen, type ReconsentScreenProps } from './ReconsentScreen';

function owed(kind: LegalPendingConsent['kind'], title: string): LegalPendingConsent {
  return {
    kind,
    document: {
      id: `${kind.toLowerCase()}-2027-01-15`,
      kind,
      version: '2027-01-15',
      title,
      effectiveAt: '2027-01-15T00:00:00+09:00',
      lastModifiedAt: '2027-01-15T00:00:00+09:00',
      summaryItems: [],
      sections: [{ type: 'paragraph', text: '전문 본문' }],
    },
  };
}

const terms = owed('TERMS_OF_SERVICE', '돔두리 이용약관');
const collection = owed('PERSONAL_DATA_COLLECTION_USE_CONSENT', '개인정보 수집·이용 동의');

function renderScreen(props: Partial<ReconsentScreenProps> = {}) {
  const handlers = {
    onCheck: vi.fn(),
    onSubmit: vi.fn(),
    onRetry: vi.fn(),
    onLogout: vi.fn(),
  };
  const view = render(
    <ReconsentScreen
      documents={{ status: 'ready', pending: [terms, collection] }}
      checks={{}}
      stale={false}
      result={null}
      submit="idle"
      focus={null}
      logout="idle"
      {...handlers}
      {...props}
    />,
  );
  return { ...view, ...handlers };
}

const submitButton = () => screen.getByRole('button', { name: reconsentCopy.submit });

// The reconsent gate: agree to every document owed, or log out or leave.
describe('ReconsentScreen', () => {
  it('lists each owed document with its effective date, its whole text and a box to agree', async () => {
    renderScreen();

    expect(
      screen.getByRole('heading', { level: 1, name: reconsentCopy.title }),
    ).toBeInTheDocument();
    for (const { document } of [terms, collection]) {
      expect(
        screen.getByRole('checkbox', { name: reconsentCopy.agree(document.title) }),
      ).not.toBeChecked();
    }
    expect(screen.getAllByText(reconsentCopy.appliesFrom('2027년 1월 15일'))).toHaveLength(2);
    const under = history.length;
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(reconsentCopy.view) })[0]!);
    const opened = screen.getByRole('dialog');
    expect(opened).toHaveTextContent('전문 본문');

    // The window holds a history entry (useBackDismiss); closing it goes back, so the test waits for that return and
    // the timer after it instead of leaving them to run after the page is gone.
    await waitFor(() => expect(history.length).toBe(under + 1));
    const returned = new Promise((resolve) =>
      globalThis.addEventListener('popstate', resolve, { once: true }),
    );
    fireEvent.click(within(opened).getByRole('button', { name: legalDocumentWindowCopy.close }));
    await returned;
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('holds the agree button with its reason until every box is checked, and pressed moves to the first box left', () => {
    const { onSubmit } = renderScreen({ checks: { [terms.document.id]: true } });

    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(submitButton()).toHaveAccessibleDescription(reconsentCopy.submitReason(2));
    fireEvent.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByRole('checkbox', { name: reconsentCopy.agree(collection.document.title) }),
    ).toHaveFocus();
  });

  it('sends the consent once every box is checked', () => {
    const { onSubmit } = renderScreen({
      checks: { [terms.document.id]: true, [collection.document.id]: true },
    });

    expect(submitButton()).not.toHaveAttribute('aria-disabled');
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('offers only logging out and leaving as the other ways, leaving at the deletion screen', () => {
    const { onLogout } = renderScreen();

    fireEvent.click(screen.getByRole('button', { name: reconsentCopy.logout }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: reconsentCopy.withdraw })).toHaveAttribute(
      'href',
      accountPaths.delete,
    );
    // Besides the logo, which goes to the arrival screen, leaving is the only link.
    const hrefs = screen.queryAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toContain(AUTH_ARRIVAL_PATH);
    expect(hrefs.filter((href) => href !== AUTH_ARRIVAL_PATH)).toEqual([accountPaths.delete]);
  });

  it('says a changed document and keeps the list to agree again (LB-R11)', () => {
    renderScreen({ stale: true });

    expect(screen.getByRole('alert')).toHaveTextContent(reconsentCopy.stale.title);
  });

  it('stops at a way to read the list again when it could not load, the ways out staying', () => {
    const { onRetry } = renderScreen({ documents: { status: 'unavailable' } });

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(reconsentCopy.loadFailed.title);
    fireEvent.click(screen.getByRole('button', { name: reconsentCopy.loadFailed.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: reconsentCopy.logout })).toBeInTheDocument();
    expect(
      within(document.body).getByRole('link', { name: reconsentCopy.withdraw }),
    ).toBeInTheDocument();
  });
});
