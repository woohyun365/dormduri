import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { serviceInquiryAddress } from '@/screens/ui/model/serviceNotices';
import { faqCopy, supportCopy } from '../model/supportCopy';
import type { FaqEntry } from '../model/supportRows';
import { FaqScreen } from './FaqScreen';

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

describe('FaqScreen', () => {
  it('opens the question of the address in the page of its kind', () => {
    render(<FaqScreen viewer={member} faqs={ready} openId="f4" />);

    expect(document.getElementById('faq-f4')).toHaveAttribute('open');
    expect(document.getElementById('faq-f1')).toBeNull();
    expect(screen.getByRole('link', { name: '신고·차단' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(faqCopy.questionMissing.title)).toBeNull();
  });

  it('says a question no longer there is gone, above every question', () => {
    render(<FaqScreen viewer={member} faqs={ready} openId="f9" />);

    expect(screen.getByText(faqCopy.questionMissing.title)).toBeVisible();
    expect(document.querySelectorAll('details')).toHaveLength(2);
    expect(document.querySelectorAll('details[open]')).toHaveLength(0);
  });

  it('starts writing from the kind shown, and from the question opened last', () => {
    render(<FaqScreen viewer={member} category="SEASON" faqs={ready} />);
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
    render(<FaqScreen viewer={signedOut} category="SEASON" faqs={ready} />);

    const href = writeLink(new RegExp(supportCopy.waysToWrite.login)) ?? '';
    expect(new URL(href, 'https://web.test').searchParams.get('next')).toBe(
      '/support/inquiries/new?category=SEASON',
    );
    expect(screen.getByText(supportCopy.waysToWrite.mail)).toBeVisible();
    expect(screen.getByText(serviceInquiryAddress)).toBeVisible();
  });
});
