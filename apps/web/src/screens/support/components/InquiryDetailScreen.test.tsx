import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { inquiryDetailCopy } from '../model/supportCopy';
import type { InquiryDetail } from '../model/supportRows';
import { InquiryDetailScreen } from './InquiryDetailScreen';

const inquiry: InquiryDetail = {
  id: 'q1',
  category: 'SEASON',
  appealCategory: null,
  subject: '시즌 신청서를 다시 고칠 수 있나요?',
  status: 'OPEN',
  createdAt: '12월 21일',
  emailReplyConsent: false,
  messages: [{ id: 'm1', sender: 'USER', at: '12월 21일 오후 3:10', body: '고칠 수 있나요?' }],
  appealOf: null,
};
const appeal: InquiryDetail = {
  ...inquiry,
  category: 'APPEAL',
  appealCategory: 'REPORT_RESULT',
  appealOf: 'report',
};
const copy = inquiryDetailCopy;

type Props = Partial<Omit<ComponentProps<typeof InquiryDetailScreen>, 'inquiry'>>;
const show = (value: InquiryDetail, props: Props = {}) =>
  render(<InquiryDetailScreen inquiry={{ status: 'ready', value }} unreadCount={0} {...props} />);

describe('InquiryDetailScreen', () => {
  it('says when an appeal sent right now gets its result, and an inquiry that it was sent', () => {
    const { unmount } = show(appeal, { justSent: true });
    expect(screen.getByText(copy.appealSent)).toBeVisible();
    unmount();

    show(inquiry, { justSent: true });
    expect(screen.getByText(copy.sent)).toBeVisible();
  });

  it('drops the sent line once the inquiry moved on', () => {
    show({ ...inquiry, status: 'WAITING_USER' }, { justSent: true });
    expect(screen.queryByText(copy.sent)).toBeNull();
  });

  it('names what an appeal is about, without a link to a page that is not there', () => {
    const { unmount } = show(appeal);
    const report = screen.getByRole('list', { name: copy.appealOf.report });
    expect(report).toHaveTextContent('신고 처리 결과');
    expect(within(report).queryByRole('link')).toBeNull();
    unmount();

    show({ ...appeal, appealCategory: 'SANCTION', appealOf: 'measure' });
    expect(screen.getByRole('list', { name: copy.appealOf.measure })).toHaveTextContent(
      '이용 제한 조치',
    );
  });

  it('takes an answer, and says a missing one under the box', () => {
    const onReply = vi.fn();
    show(inquiry, { onReply });
    const send = screen.getByRole('button', { name: copy.replySend });

    fireEvent.click(send);
    const box = screen.getByRole('textbox', { name: copy.reply });
    expect(box).toHaveFocus();
    expect(box).toHaveAccessibleDescription(copy.replyMissing);
    expect(onReply).not.toHaveBeenCalled();

    fireEvent.change(box, { target: { value: ' 고마워요 ' } });
    fireEvent.click(send);
    expect(onReply).toHaveBeenCalledWith('고마워요');
  });

  it('closes the answer box of a closed inquiry and leads to a new one', () => {
    show({ ...inquiry, status: 'CLOSED' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('link', { name: copy.closed.action })).toHaveAttribute(
      'href',
      '/support/inquiries/new',
    );
  });

  it('turns the mailed answers off, on a closed inquiry too, and has no way to turn them on', () => {
    const onMailOff = vi.fn();
    const { unmount } = show(
      { ...inquiry, status: 'CLOSED', emailReplyConsent: true },
      { onMailOff },
    );
    fireEvent.click(screen.getByRole('button', { name: copy.mail.offName }));
    expect(onMailOff).toHaveBeenCalledOnce();
    unmount();

    show(inquiry, { mail: 'done', focus: { target: 'mailResult', id: 1 } });
    expect(screen.getByText(copy.mail.done).closest('[role="status"]')).toHaveFocus();
    expect(screen.queryByText(copy.mail.title)).toBeNull();
  });

  it('reads an inquiry it cannot show as not found, without saying whose it is', () => {
    render(<InquiryDetailScreen inquiry={{ status: 'missing' }} unreadCount={0} />);
    expect(screen.getByRole('heading', { level: 1, name: copy.missing.title })).toBeVisible();
    expect(screen.getByRole('link', { name: copy.missing.action })).toHaveAttribute(
      'href',
      '/support/inquiries',
    );
  });
});
