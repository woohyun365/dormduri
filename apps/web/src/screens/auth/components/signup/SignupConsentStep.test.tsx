import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { legalDocumentCopy } from '@/screens/ui/model/legalDocumentCopy';
import { ALL_CONSENT_CHECKS, NO_CONSENT_CHECKS } from '../../model/signupConsent';
import { legalDocumentWindowCopy, legalLinkCopy } from '../../model/frameCopy';
import { signupConsentCopy, signupFlowCopy } from '../../model/signupCopy';
import { SignupConsentStep, type SignupConsentStepProps } from './SignupConsentStep';

const bundle = seedActiveLegalDocumentsBundle();
const copy = signupConsentCopy;

function show(props: Partial<SignupConsentStepProps> = {}) {
  const handlers = { onChecksChange: vi.fn(), onRetry: vi.fn(), onNext: vi.fn(), onBack: vi.fn() };
  render(
    <SignupConsentStep
      documents={{ status: 'ready', bundle }}
      checks={NO_CONSENT_CHECKS}
      stale={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const item = (name: string) => screen.getByRole('checkbox', { name: `${copy.required} ${name}` });

describe('SignupConsentStep', () => {
  // The privacy policy is told and not agreed to (Personal Information Protection Act 30; docs/policies/legal-basis.md
  // LB-R11 names the documents a consent is taken for), so exactly these three are asked.
  it('asks for three items, each named as required, and shows the privacy policy without a checkbox', () => {
    show();
    expect(item(copy.age)).toBeInTheDocument();
    expect(item(copy.terms)).toBeInTheDocument();
    expect(item(copy.collection)).toHaveAccessibleDescription(copy.collectionSummary);
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);

    // It opens over the step, as the documents above it do, so what was typed stays (Owner 2026-12-28).
    fireEvent.click(screen.getByRole('button', { name: new RegExp(copy.privacyTitle) }));
    const opened = screen.getByRole('dialog', { name: bundle.privacyPolicy.title });
    expect(within(opened).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it.each(['loading', 'unavailable'] as const)(
    'links the public privacy policy in a new tab while the documents are %s',
    (status) => {
      show({ documents: { status } });
      const policy = screen.getByRole('link', { name: new RegExp(copy.privacyTitle) });
      expect(policy).toHaveAttribute('href', '/privacy');
      expect(policy).toHaveAttribute('target', '_blank');
      expect(policy).toHaveAccessibleName(new RegExp(legalLinkCopy.newTab));
    },
  );

  it('checks or clears everything with the first box', () => {
    const { onChecksChange } = show();
    fireEvent.click(screen.getByRole('checkbox', { name: copy.all }));
    expect(onChecksChange).toHaveBeenLastCalledWith(ALL_CONSENT_CHECKS);
  });

  it('says why the next button does nothing until every item is checked', () => {
    show({ checks: { ...ALL_CONSENT_CHECKS, collection: false } });
    expect(screen.getByRole('button', { name: signupFlowCopy.next })).toHaveAccessibleDescription(
      copy.incomplete,
    );
  });

  it('goes on once every item is checked', () => {
    const { onNext } = show({ checks: ALL_CONSENT_CHECKS });
    fireEvent.click(screen.getByRole('button', { name: signupFlowCopy.next }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('waits for the documents without a button to press', async () => {
    show({ documents: { status: 'loading' } });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(await screen.findByText(copy.loading.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: signupFlowCopy.next })).not.toBeInTheDocument();
  });

  it('keeps the place of a keyboard on the title when the retry button goes away', () => {
    const { onRetry } = show({ documents: { status: 'unavailable' } });
    const retry = screen.getByRole('button', { name: copy.loadFailed.retry });
    retry.focus();
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  describe('a document over the step', () => {
    const view = () =>
      screen.getByRole('button', { name: (name) => name.endsWith(`(${copy.collection})`) });
    const open = () => {
      view().focus();
      fireEvent.click(view());
      return screen.getByRole('dialog', {
        name: bundle.personalDataCollectionUseConsent.title,
      });
    };

    it('shows its date, key points and whole text in order, the version the consent is for', () => {
      show();
      const text = open().textContent ?? '';
      const { effectiveAt, sections, summaryItems, title } =
        bundle.personalDataCollectionUseConsent;
      const parts = [
        title,
        legalDocumentCopy.effectiveOn(formatLegalDate(effectiveAt)),
        legalDocumentCopy.summaryLabel,
        ...summaryItems,
        legalDocumentCopy.tocLabel,
        ...sections.flatMap((section) => (section.type === 'heading' ? [section.text] : [])),
        ...sections.flatMap((section) => {
          if (section.type === 'list') return section.items;
          if (section.type === 'table') return [...section.headers, ...section.rows.flat()];
          return [section.text];
        }),
      ];
      let from = text.indexOf(title, text.indexOf(title) + 1);
      for (const part of parts) {
        const at = text.indexOf(part, from);
        expect(at, part).toBeGreaterThanOrEqual(from);
        from = at + part.length;
      }
    });

    it('scrolls the title with the text, which takes the keyboard, and keeps the close button out of it', () => {
      show();
      const dialog = open();
      const { title } = bundle.personalDataCollectionUseConsent;
      const text = within(dialog).getByRole('region', { name: title });

      expect(text).toHaveAttribute('tabindex', '0');
      expect(within(text).getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
      const close = within(dialog).getByRole('button', { name: legalDocumentWindowCopy.close });
      expect(text).not.toContainElement(close);
    });

    it('goes to an article from its folded contents and leaves the address of the signup alone', () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      show();
      const dialog = open();
      const contents = within(dialog).getByText(legalDocumentCopy.tocLabel);
      const folded = contents.closest('details') as HTMLDetailsElement;
      expect(folded.open).toBe(false);
      folded.open = true;
      const address = location.href;
      const link = within(folded).getAllByRole('link')[1] as HTMLElement;
      fireEvent.click(link);

      expect(folded.open).toBe(false);
      expect(location.href).toBe(address);
      expect(document.activeElement).toHaveTextContent(link.textContent ?? '');
      expect(scroll).toHaveBeenCalledTimes(1);
    });

    it('closes with its button and on going back, with the focus where it was opened', async () => {
      show();
      fireEvent.click(within(open()).getByRole('button', { name: legalDocumentWindowCopy.close }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view()).toHaveFocus();

      const under = history.length;
      open();
      await waitFor(() => expect(history.length).toBe(under + 1));
      const popped = new Promise((resolve) =>
        window.addEventListener('popstate', resolve, { once: true }),
      );
      await act(async () => {
        history.back();
        await popped;
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(view()).toHaveFocus();
    });
  });
});
