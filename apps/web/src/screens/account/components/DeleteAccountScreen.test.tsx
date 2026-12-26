import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  const handlers = { onChange: vi.fn(), onSubmit: vi.fn(), onConfirm: vi.fn(), onCancel: vi.fn() };
  render(
    <DeleteAccountScreen
      password="sample-password"
      result={null}
      blocked={false}
      submitting={false}
      focus={null}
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

  it('a member in the season (409) gets the box with one line each, the field and the button off', () => {
    const { onSubmit } = renderScreen({ blocked: true });

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.seasonBlocked.title);
    expect(box).toHaveTextContent(deleteCopy.seasonBlocked.detail);
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleDescription(
      `${deleteCopy.seasonBlocked.title} ${deleteCopy.seasonBlocked.detail}`,
    );
    fireEvent.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('an operator check account (403) gets the box at the button, the field and the button stay on', () => {
    const { onSubmit } = renderScreen({ synthetic: true });

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.synthetic.title);
    expect(box).toHaveTextContent(deleteCopy.synthetic.detail);
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeEnabled();
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).toHaveAccessibleDescription(
      `${deleteCopy.synthetic.title} ${deleteCopy.synthetic.detail}`,
    );
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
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
