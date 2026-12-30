import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InquiryAddress } from '../model/inquiryAddress';
import { inquiryFormCopy } from '../model/supportCopy';
import { InquiryFormScreen } from './InquiryFormScreen';

const plain: InquiryAddress = { category: null, appeal: null, related: null, faq: null };
const reportAppeal: InquiryAddress = {
  ...plain,
  category: 'APPEAL',
  appeal: 'REPORT_RESULT',
  related: 'r3',
};
const copy = inquiryFormCopy;
const kinds = (name: string) => screen.getByRole('radiogroup', { name });
const send = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

// An appeal is the same form opened with its record in the address (Owner OUX-Q3): the kind is fixed, and an appeal
// against a report's result starts with its kind picked (APPEAL with REPORT_RESULT).
describe('InquiryFormScreen', () => {
  it("starts an appeal against a report's result with its kind picked and no other kind of inquiry", () => {
    render(<InquiryFormScreen unreadCount={0} address={reportAppeal} />);

    expect(screen.getByRole('heading', { level: 1, name: copy.appealTitle })).toBeInTheDocument();
    expect(screen.getByText(copy.appealDescription.report)).toBeVisible();
    expect(within(kinds(copy.appealCategory)).getByRole('radio', { checked: true })).toBe(
      screen.getByRole('radio', { name: '신고 처리 결과' }),
    );
    expect(screen.queryByRole('radiogroup', { name: copy.category })).toBeNull();
  });

  it('leaves the kind of an appeal against a measure to the member', () => {
    render(<InquiryFormScreen unreadCount={0} address={{ ...reportAppeal, appeal: null }} />);

    expect(screen.getByText(copy.appealDescription.measure, { exact: false })).toBeVisible();
    const choices = within(kinds(copy.appealCategory)).getAllByRole('radio');
    expect(choices.length).toBeGreaterThan(1);
    for (const choice of choices) expect(choice).not.toBeChecked();
  });

  it('tells a restricted member neither when the answer comes nor of the notices, which do not open for them', () => {
    const restricted = { logout: 'idle', onLogout: vi.fn() } as const;
    render(
      <InquiryFormScreen
        unreadCount={0}
        address={{ ...plain, category: 'PRIVACY_REQUEST' }}
        restricted={restricted}
      />,
    );

    expect(screen.queryByText(/하루 안에/)).toBeNull();
    expect(screen.queryByText(/알림/)).toBeNull();
  });

  it('says each missing field under itself, takes the focus to the first and sends nothing', () => {
    const onSubmit = vi.fn();
    render(<InquiryFormScreen unreadCount={0} address={plain} onSubmit={onSubmit} />);

    send(copy.submit);

    for (const words of [copy.categoryMissing, copy.subjectMissing, copy.bodyMissing]) {
      expect(screen.getByText(words)).toBeVisible();
    }
    expect(kinds(copy.category)).toHaveAccessibleDescription(copy.categoryMissing);
    expect(within(kinds(copy.category)).getAllByRole('radio')[0]).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends the filled form, the mailed answer only when the member asked for it', () => {
    const onSubmit = vi.fn();
    render(
      <InquiryFormScreen
        unreadCount={0}
        address={{ ...plain, category: 'SEASON' }}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: copy.subject }), {
      target: { value: '제목' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: copy.body }), {
      target: { value: '본문' },
    });
    send(copy.submit);
    expect(onSubmit).toHaveBeenLastCalledWith({
      category: 'SEASON',
      appealCategory: null,
      subject: '제목',
      body: '본문',
      emailReplyConsent: false,
    });

    fireEvent.click(screen.getByRole('checkbox', { name: copy.emailConsent }));
    send(copy.submit);
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ emailReplyConsent: true }));
  });

  it('keeps what was written after a refused send and moves the focus to the reason', () => {
    const initial = { category: 'BUG', subject: '제목', body: '본문' } as const;
    const { rerender } = render(
      <InquiryFormScreen unreadCount={0} address={plain} initial={initial} />,
    );
    rerender(
      <InquiryFormScreen
        unreadCount={0}
        address={plain}
        initial={initial}
        submit={{ status: 'limited', until: '12월 21일 오후 9:10' }}
        focus={{ target: 'result', id: 1 }}
      />,
    );

    const reason = screen.getByRole('alert');
    expect(reason).toHaveTextContent('12월 21일 오후 9:10부터 다시 보낼 수 있어요');
    expect(reason).toHaveFocus();
    expect(screen.getByRole('textbox', { name: copy.body })).toHaveValue('본문');
  });

  it('counts the subject and takes no more than 50 letters of it', () => {
    render(<InquiryFormScreen unreadCount={0} address={plain} />);
    const subject = screen.getByRole('textbox', { name: copy.subject });
    expect(subject).toHaveAttribute('maxlength', '50');
    fireEvent.change(subject, { target: { value: '가'.repeat(22) } });
    expect(subject).toHaveAccessibleDescription('22 / 50자');
  });

  it('takes 1,000 letters of an inquiry and 2,000 of an appeal, and counts them', () => {
    const body = () => screen.getByRole('textbox', { name: copy.body });
    const { unmount } = render(<InquiryFormScreen unreadCount={0} address={plain} />);
    expect(body()).toHaveAttribute('maxlength', '1000');
    fireEvent.change(body(), { target: { value: '가'.repeat(1_000) } });
    expect(body()).toHaveAccessibleDescription('1,000 / 1,000자');
    unmount();

    render(<InquiryFormScreen unreadCount={0} address={{ ...plain, category: 'APPEAL' }} />);
    expect(body()).toHaveAttribute('maxlength', '2000');
    expect(body()).toHaveAccessibleDescription('0 / 2,000자');
  });

  it('does not send words longer than the kind takes, and says how many fit', () => {
    const onSubmit = vi.fn();
    render(
      <InquiryFormScreen
        unreadCount={0}
        address={{ ...plain, category: 'BUG' }}
        initial={{ subject: '제목', body: '가'.repeat(1_001) }}
        onSubmit={onSubmit}
      />,
    );
    send(copy.submit);
    const body = screen.getByRole('textbox', { name: copy.body });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(body).toHaveFocus();
    expect(body).toHaveAccessibleDescription('내용은 1,000자까지 쓸 수 있어요. 1,001 / 1,000자');
  });

  it('keeps an older, longer subject whole, says from the start that it is too long, and sends it once it is shorter', () => {
    const onSubmit = vi.fn();
    const older = '가'.repeat(51);
    render(
      <InquiryFormScreen
        unreadCount={0}
        address={{ ...plain, category: 'BUG' }}
        initial={{ subject: older, body: '아직도 안 보여요.' }}
        onSubmit={onSubmit}
      />,
    );
    const subject = screen.getByRole('textbox', { name: copy.subject });
    expect(subject).toHaveValue(older);
    expect(subject).toHaveAccessibleDescription('제목은 50자까지 쓸 수 있어요. 51 / 50자');
    send(copy.submit);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(subject).toHaveFocus();
    expect(subject).toHaveValue(older);

    fireEvent.change(subject, { target: { value: '가'.repeat(50) } });
    expect(subject).toHaveAccessibleDescription('50 / 50자');
    expect(subject).not.toBeInvalid();
    send(copy.submit);
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ subject: '가'.repeat(50) }),
    );
  });
});
