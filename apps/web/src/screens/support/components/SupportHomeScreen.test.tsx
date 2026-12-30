import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { serviceInquiryAddress } from '@/screens/ui/model/serviceNotices';
import { faqCopy, supportCopy } from '../model/supportCopy';
import type { FaqEntry } from '../model/supportRows';
import { SupportHomeScreen } from './SupportHomeScreen';

const faqs: FaqEntry[] = [
  {
    id: 'f1',
    category: 'SEASON',
    question: '시즌 신청서를 고칠 수 있나요?',
    answer: '마감 전에는 고칠 수 있어요.',
  },
  {
    id: 'f4',
    category: 'REPORT_OR_BLOCK',
    question: '신고하면 어떻게 처리되나요?',
    answer: '운영팀이 확인해요.',
  },
];
const ready = { status: 'ready', value: faqs } as const;
const member = { signedIn: true, unreadCount: 0 } as const;
const signedOut = { signedIn: false, returnTo: '/support/faq' } as const;

const writeLink = (name: string | RegExp) =>
  screen.getByRole('link', { name }).getAttribute('href');

describe('SupportHomeScreen', () => {
  it('opens the question of the address in the page of its kind', () => {
    render(<SupportHomeScreen viewer={member} faqs={ready} openId="f4" />);

    expect(document.getElementById('faq-f4')).toHaveAttribute('open');
    expect(document.getElementById('faq-f1')).toBeNull();
    expect(screen.getByRole('link', { name: '신고·차단' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(faqCopy.questionMissing.title)).toBeNull();
  });

  it('says a question no longer there is gone, above every question', () => {
    render(<SupportHomeScreen viewer={member} faqs={ready} openId="f9" />);

    expect(screen.getByText(faqCopy.questionMissing.title)).toBeVisible();
    expect(document.querySelectorAll('details')).toHaveLength(2);
    expect(document.querySelectorAll('details[open]')).toHaveLength(0);
  });

  it('starts writing from the kind shown, and from the question opened last', () => {
    render(<SupportHomeScreen viewer={member} category="SEASON" faqs={ready} />);
    expect(writeLink(new RegExp(supportCopy.write))).toBe('/support/inquiries/new?category=SEASON');
    expect(screen.queryByText(supportCopy.waysToWrite.mail)).toBeNull();

    const question = document.getElementById('faq-f1') as HTMLDetailsElement;
    question.open = true;
    fireEvent(question, new Event('toggle'));
    expect(writeLink(new RegExp(supportCopy.write))).toBe(
      '/support/inquiries/new?category=SEASON&faq=f1',
    );
  });

  it('sends a signed-out visitor to the login first and shows the address to write to', () => {
    render(<SupportHomeScreen viewer={signedOut} category="SEASON" faqs={ready} />);

    const href = writeLink(new RegExp(supportCopy.waysToWrite.login)) ?? '';
    expect(new URL(href, 'https://web.test').searchParams.get('next')).toBe(
      '/support/inquiries/new?category=SEASON',
    );
    expect(screen.getByText(supportCopy.waysToWrite.mail)).toBeVisible();
    expect(screen.getByText(serviceInquiryAddress)).toBeVisible();
  });

  const search = (words: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: faqCopy.search }), {
      target: { value: words },
    });
  const shown = () => [...document.querySelectorAll('details')].map(({ id }) => id);

  it.each([
    ['a word of the question', '신청서', ['faq-f1']],
    ['a word of the answer', '운영팀', ['faq-f4']],
    ['the name of the topic', '시즌', ['faq-f1']],
    ['words without their spaces', '시즌신청서', ['faq-f1']],
    ['words in any order', '처리 신고하면', ['faq-f4']],
  ])('finds a question by %s, whatever the topic shown', (_what, words, found) => {
    render(<SupportHomeScreen viewer={member} category="ACCOUNT" faqs={ready} />);
    expect(shown()).toEqual([]);
    search(words);
    expect(shown()).toEqual(found);
    expect(screen.getByRole('status')).toHaveTextContent(faqCopy.found(found.length));
    expect(screen.getByRole('link', { name: faqCopy.all })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: faqCopy.clearSearch }));
    expect(shown()).toEqual([]);
    expect(screen.getByRole('textbox', { name: faqCopy.search })).toHaveFocus();
  });

  it('says that nothing was found, and still leads to writing', () => {
    render(<SupportHomeScreen viewer={member} faqs={ready} />);
    search('식당 차림표');
    expect(shown()).toEqual([]);
    expect(screen.getByText(faqCopy.none.title)).toBeVisible();
    expect(writeLink(supportCopy.write)).toBe('/support/inquiries/new');
  });

  it('says that nothing was found in the line that was there before the search', () => {
    render(<SupportHomeScreen viewer={member} faqs={ready} />);
    const said = screen.getByRole('status');
    expect(said).toBeEmptyDOMElement();
    search('신청서');
    expect(said).toHaveTextContent(faqCopy.found(1));
    search('식당 차림표');
    expect(screen.getByRole('status')).toBe(said);
    expect(said).toHaveTextContent(faqCopy.none.title);
  });

  it('leaves the search when a topic is picked', () => {
    const onTopic = vi.fn();
    render(<SupportHomeScreen viewer={member} faqs={ready} onTopic={onTopic} />);
    search('신고');
    expect(shown()).toEqual(['faq-f4']);
    fireEvent.click(screen.getByRole('combobox', { name: supportCopy.categoriesName }));
    fireEvent.click(screen.getByRole('option', { name: '시즌' }));
    expect(onTopic).toHaveBeenCalledExactlyOnceWith('/support/faq?category=SEASON');
    expect(screen.getByRole('textbox', { name: faqCopy.search })).toHaveValue('');
  });
});
