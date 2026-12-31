import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_DELETION_NOTE_MAX_LENGTH } from '@repo/account-contract';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { accountMenuCopy } from '../model/accountCopy';
import { deleteCopy } from '../model/deleteCopy';
import {
  DeleteAccountDoneScreen,
  DeleteAccountScreen,
  type DeleteAccountScreenProps,
} from './DeleteAccountScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screen after leaving draws its picture from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

function renderScreen(props: Partial<DeleteAccountScreenProps> = {}) {
  const handlers = {
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    onReasonChange: vi.fn(),
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  };
  render(
    <DeleteAccountScreen
      password="sample-password"
      result={null}
      blocked={false}
      reason={null}
      submitting={false}
      focus={null}
      startChecked
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const submitButton = () => screen.getByRole('button', { name: deleteCopy.submit });

// Leaving the service (Owner 2026-12-09).
describe('DeleteAccountScreen', () => {
  // The question gives its history entry back after it closes (useBackDismiss); the last case must not end before that.
  afterEach(async () => {
    cleanup();
    await waitFor(() => expect(history.state ?? {}).not.toHaveProperty('dormduriWindow'));
    await waitFor(() => expect(history.scrollRestoration).not.toBe('manual'));
  });

  it('says what the service does afterwards, each in its own row, then takes the password again', () => {
    const { onSubmit } = renderScreen();

    const facts = screen.getByRole('region', { name: deleteCopy.factsTitle });
    expect(facts).toHaveTextContent(deleteCopy.facts.identity);
    expect(facts).toHaveTextContent(deleteCopy.facts.chats);
    expect(facts).toHaveTextContent(deleteCopy.facts.records);
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeInTheDocument();
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  // Owner 2026-12-31: no words on the screen say why the button is off, a screen reader alone is told.
  it('is off until the box is ticked, and pressed then moves the focus to the box', () => {
    const { onSubmit } = renderScreen({ startChecked: false });

    const box = screen.getByRole('checkbox', { name: deleteCopy.agree });
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(submitButton()).toHaveAccessibleDescription(deleteCopy.agreeReason);
    expect(screen.getByText(deleteCopy.agreeReason)).toHaveClass('sr-only');
    fireEvent.click(submitButton());
    expect(box).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(box);
    expect(submitButton()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(deleteCopy.agreeReason)).toBeNull();
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the season', { blocked: true }],
    ['a check account', { synthetic: true }],
    ['a failure', { result: { kind: 'server', waitSeconds: 0 } }],
  ] as const)('says why right over the button, after the password (%s)', (_why, props) => {
    renderScreen(props);

    const { DOCUMENT_POSITION_FOLLOWING } = Node;
    const said = screen.getByRole('alert');
    const field = screen.getByLabelText(deleteCopy.passwordLabel);
    expect(field.compareDocumentPosition(said)).toBe(DOCUMENT_POSITION_FOLLOWING);
    expect(said.nextElementSibling).toBe(submitButton());
  });

  it('says the box is why it is off when the box is cleared after a failure', () => {
    renderScreen({ result: { kind: 'server', waitSeconds: 0 } });
    expect(submitButton()).toHaveAttribute(
      'aria-describedby',
      screen.getByRole('alert').getAttribute('id'),
    );

    fireEvent.click(screen.getByRole('checkbox', { name: deleteCopy.agree }));
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    expect(submitButton()).toHaveAccessibleDescription(deleteCopy.agreeReason);
  });

  it('moves the focus to the cleared box, not to the wait, when it is pressed while a limit runs', () => {
    const { onSubmit } = renderScreen({ result: { kind: 'throttled', waitSeconds: 42 } });
    const box = screen.getByRole('checkbox', { name: deleteCopy.agree });
    const button = screen.getByRole('button', { name: new RegExp(deleteCopy.submit) });

    fireEvent.click(button);
    expect(box).not.toHaveFocus();
    fireEvent.click(box);
    fireEvent.click(button);
    expect(box).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('gives the focus to the button when a limit ends and its words leave with it', () => {
    const waiting = { kind: 'throttled', waitSeconds: 1 } as const;
    const handlers = {
      onChange: vi.fn(),
      onSubmit: vi.fn(),
      onReasonChange: vi.fn(),
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    };
    const at = (result: DeleteAccountScreenProps['result']) => (
      <DeleteAccountScreen
        password="sample-password"
        result={result}
        blocked={false}
        reason={null}
        submitting={false}
        focus={{ target: 'result', id: 1 }}
        startChecked
        {...handlers}
      />
    );
    const { rerender } = render(at(waiting));
    expect(screen.getByRole('alert')).toHaveFocus();
    rerender(at(null));
    expect(submitButton()).toHaveFocus();

    // Words that leave while the member is at the field take no focus.
    rerender(at(waiting));
    screen.getByLabelText(deleteCopy.passwordLabel).focus();
    rerender(at(null));
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveFocus();
  });

  it('marks leaving as the page shown in the account menu', () => {
    renderScreen();

    const item = screen.getByRole('link', { name: accountMenuCopy.delete });
    expect(item).toHaveAttribute('aria-current', 'page');
  });

  it('says a wrong password at the field', () => {
    renderScreen({ error: deleteCopy.wrongPassword });

    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveAccessibleDescription(
      expect.stringContaining(deleteCopy.wrongPassword),
    );
  });

  it('a member in the season (409) is told in one line each, the box, the field and the button off', () => {
    const { onSubmit } = renderScreen({ blocked: true });

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.seasonBlocked.title);
    expect(box).toHaveTextContent(deleteCopy.seasonBlocked.detail);
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleDescription(
      `${deleteCopy.seasonBlocked.title} ${deleteCopy.seasonBlocked.detail}`,
    );
    fireEvent.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('an operator check account (403) is told at the button, the box, the field and the button off', () => {
    const { onSubmit } = renderScreen({ synthetic: true });

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.synthetic.title);
    expect(box).toHaveTextContent(deleteCopy.synthetic.detail);
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleDescription(
      `${deleteCopy.synthetic.title} ${deleteCopy.synthetic.detail}`,
    );
    fireEvent.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('asks once more in a window, whose two buttons answer it', () => {
    const { onSubmit, onConfirm, onCancel } = renderScreen({ confirming: true });

    const question = screen.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    // The page's button is off behind the window, so only one '탈퇴하기' looks ready to press.
    const pageButton = screen
      .getAllByRole('button', { name: deleteCopy.submit })
      .find((button) => !question.contains(button))!;
    expect(pageButton).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(pageButton);
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: deleteCopy.confirm.submit }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(within(question).getByRole('button', { name: deleteCopy.confirm.cancel }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('tells every member the same line on signing up again', () => {
    renderScreen();

    expect(screen.getByRole('region', { name: deleteCopy.factsTitle })).toHaveTextContent(
      deleteCopy.facts.rejoin,
    );
  });

  it('asks why in the window only: one of eight, or none', () => {
    const { onReasonChange, onConfirm } = renderScreen({ confirming: true });

    const group = screen.getByRole('radiogroup', { name: deleteCopy.reason.label });
    expect(screen.getByRole('alertdialog')).toContainElement(group);
    expect(group).toHaveAccessibleDescription(deleteCopy.reason.clearHint);
    const choices = within(group).getAllByRole('radio');
    expect(choices.map((choice) => (choice as HTMLInputElement).labels?.[0]?.textContent)).toEqual(
      Object.values(deleteCopy.reason.options),
    );
    for (const choice of choices) expect(choice).not.toBeChecked();
    expect(within(group).queryByRole('textbox')).toBeNull();

    fireEvent.click(within(group).getByRole('radio', { name: deleteCopy.reason.options.OTHER }));
    expect(onReasonChange).toHaveBeenCalledExactlyOnceWith('OTHER');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('takes the chosen reason back when it is pressed again, and changes it when another is', () => {
    const { onReasonChange } = renderScreen({ confirming: true, reason: 'OTHER' });

    const choice = screen.getByRole('radio', { name: deleteCopy.reason.options.OTHER });
    expect(choice).toBeChecked();
    fireEvent.click(choice);
    expect(onReasonChange).toHaveBeenCalledExactlyOnceWith(null);
    fireEvent.click(screen.getByRole('radio', { name: deleteCopy.reason.options.RARELY_USED }));
    expect(onReasonChange).toHaveBeenLastCalledWith('RARELY_USED');
  });

  it('has a field under the last reason alone, with how much is written of what fits', () => {
    const onNoteChange = vi.fn();
    renderScreen({ confirming: true, reason: 'OTHER', note: '직접 쓴 글', onNoteChange });

    const field = screen.getByRole('textbox', { name: deleteCopy.note.label });
    expect(screen.getByRole('alertdialog')).toContainElement(field);
    expect(field).toHaveValue('직접 쓴 글');
    expect(field).toHaveAccessibleDescription(
      `${deleteCopy.note.hint} 6/${ACCOUNT_DELETION_NOTE_MAX_LENGTH}`,
    );
    expect(field).toHaveAttribute('maxlength', String(ACCOUNT_DELETION_NOTE_MAX_LENGTH));
    fireEvent.change(field, { target: { value: '고친 글' } });
    expect(onNoteChange).toHaveBeenCalledExactlyOnceWith('고친 글');
  });

  it.each([
    ['another reason', { reason: 'HARD_TO_USE', note: '직접 쓴 글' }],
    ['no reason', { reason: null, note: '직접 쓴 글' }],
    ['a service that takes no note', { reason: 'OTHER', note: null }],
  ] as const)('has no field for %s', (_what, props) => {
    renderScreen({ confirming: true, ...props });

    expect(within(screen.getByRole('alertdialog')).queryByRole('textbox')).toBeNull();
  });

  it('brings the field into view as the window opens with its reason, and as that is chosen', () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    const at = (reason: DeleteAccountScreenProps['reason']) => (
      <DeleteAccountScreen
        password="sample-password"
        result={null}
        blocked={false}
        confirming
        reason={reason}
        note=""
        submitting={false}
        focus={null}
        startChecked
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        onReasonChange={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const { rerender } = render(at('OTHER'));
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    rerender(at('HARD_TO_USE'));
    expect(scrolled).toHaveBeenCalledTimes(1);
    rerender(at('OTHER'));
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it('takes no writing while the request runs', () => {
    renderScreen({ confirming: true, reason: 'OTHER', note: '직접 쓴 글', submitting: true });

    expect(screen.getByRole('textbox', { name: deleteCopy.note.label })).toBeDisabled();
  });

  // Browsers send no click for Space on a radio that is on (jsdom has no such rule), so the key itself takes it back.
  it('takes the chosen reason back with Space too', () => {
    const { onReasonChange } = renderScreen({ confirming: true, reason: 'OTHER' });

    const choice = screen.getByRole('radio', { name: deleteCopy.reason.options.OTHER });
    fireEvent.keyUp(choice, { key: 'Tab' });
    expect(onReasonChange).not.toHaveBeenCalled();
    // Not prevented, the browser would take the press as choosing it again.
    expect(fireEvent.keyUp(choice, { key: ' ' })).toBe(false);
    expect(onReasonChange).toHaveBeenCalledExactlyOnceWith(null);
    const other = screen.getByRole('radio', { name: deleteCopy.reason.options.RARELY_USED });
    expect(fireEvent.keyUp(other, { key: ' ' })).toBe(true);
    expect(onReasonChange).toHaveBeenCalledTimes(1);
  });

  it('does not ask why on the page, nor of a member in the season', () => {
    renderScreen({ blocked: true });

    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('keeps the reason as it was while the request runs', () => {
    renderScreen({ confirming: true, reason: 'OTHER', submitting: true });

    for (const choice of screen.getAllByRole('radio')) expect(choice).toBeDisabled();
    expect(screen.getByRole('radio', { name: deleteCopy.reason.options.OTHER })).toBeChecked();
  });

  it('holds the page button and both answers of the question while the request runs', () => {
    const { onSubmit, onConfirm, onCancel } = renderScreen({ confirming: true, submitting: true });

    const question = screen.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    const answers = within(question).getAllByRole('button');
    expect(answers).toHaveLength(2);
    const pageButton = screen
      .getAllByRole('button', { name: deleteCopy.submit })
      .find((button) => !question.contains(button))!;
    for (const button of [pageButton, ...answers]) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
    }
    fireEvent(question, new Event('cancel', { cancelable: true }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(within(question).getByRole('status')).toHaveTextContent(deleteCopy.submitting);
  });

  it('after leaving says it is done, what the service did, and offers only the way home', () => {
    const onHome = vi.fn();
    render(<DeleteAccountDoneScreen onHome={onHome} />);

    expect(screen.getByRole('heading', { level: 1, name: deleteCopy.done.title })).toHaveFocus();
    for (const fact of deleteCopy.done.facts) {
      expect(screen.getByText(fact)).toBeInTheDocument();
    }
    expect(screen.queryByRole('navigation')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: deleteCopy.done.home }));
    expect(onHome).toHaveBeenCalledTimes(1);
  });

  it('after leaving sends the logo home the same full way, not by the link', () => {
    const onHome = vi.fn();
    render(<DeleteAccountDoneScreen onHome={onHome} />);

    const logo = screen.getByRole('link', { name: frameCopy.home });
    // The account is gone, so its address is the landing's, not the arrival screen's.
    expect(logo).toHaveAttribute('href', '/');
    expect(fireEvent.click(logo)).toBe(false);
    expect(onHome).toHaveBeenCalledTimes(1);
  });
});
