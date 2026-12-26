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

  it('names the record an appeal is about with the way to it, and only its kind when it cannot be read', () => {
    const appealed = { title: '프로필 · 룸메 후보 신고', path: '/account/records/reports/r3' };
    const { unmount } = show(appeal, { appealed });
    const link = within(screen.getByRole('list', { name: copy.appealOf.report })).getByRole('link');
    expect(link).toHaveAttribute('href', appealed.path);
    expect(link).toHaveTextContent(/프로필 · 룸메 후보 신고.*신고 처리 결과/);
    unmount();

    const { unmount: unmountUnread } = show(appeal);
    const report = screen.getByRole('list', { name: copy.appealOf.report });
    expect(report).toHaveTextContent('신고 처리 결과');
    expect(within(report).queryByRole('link')).toBeNull();
    unmountUnread();

    show({ ...appeal, appealCategory: 'SANCTION', appealOf: 'measure' });
    expect(screen.getByRole('list', { name: copy.appealOf.measure })).toHaveTextContent(
      '이용 제한 조치',
    );
  });

  it('shows neither the kind nor the record of an appeal while the record is read', () => {
    show(appeal, { appealed: 'loading' });
    expect(screen.getByRole('heading', { name: copy.appealOf.report })).toBeVisible();
    expect(screen.queryByRole('list', { name: copy.appealOf.report })).toBeNull();
    expect(screen.getByRole('button', { name: copy.replySend })).toBeVisible();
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

  it('locks the answer box of a closed inquiry in its place and leads to a new one', () => {
    show({ ...inquiry, status: 'CLOSED' });
    const answer = screen.getByRole('heading', { level: 2, name: copy.reply }).closest('section')!;
    expect(within(answer).getByText(copy.closed.reason)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: copy.replySend })).toBeNull();
    expect(within(answer).getByRole('link', { name: copy.closed.action })).toHaveAttribute(
      'href',
      '/support/inquiries/new',
    );
  });

  it.each([true, false])('asks for the other side of the mailed answers (now %s)', (on) => {
    const onMailChange = vi.fn();
    show({ ...inquiry, emailReplyConsent: on }, { onMailChange });
    const mail = screen.getByRole('switch', { name: copy.mail.title });
    expect(mail).toHaveAttribute('aria-checked', String(on));
    fireEvent.click(mail);
    expect(onMailChange).toHaveBeenCalledExactlyOnceWith(!on);
  });

  it('shows the asked side while it is saved, takes no second press, and goes back when it failed', () => {
    const onMailChange = vi.fn();
    const { unmount } = show(inquiry, { mail: 'pending', onMailChange });
    const saving = screen.getByRole('switch', { name: copy.mail.title });
    expect(saving).toHaveAttribute('aria-checked', 'true');
    expect(saving).toHaveAttribute('aria-disabled', 'true');
    expect(saving).toBeEnabled();
    fireEvent.click(saving);
    expect(onMailChange).not.toHaveBeenCalled();
    unmount();

    show(inquiry, { mail: 'failed', onMailChange });
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent(copy.mail.failed.title);
  });

  it('has no mail switch on a closed inquiry', () => {
    show({ ...inquiry, status: 'CLOSED', emailReplyConsent: true });
    expect(screen.queryByRole('switch')).toBeNull();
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
