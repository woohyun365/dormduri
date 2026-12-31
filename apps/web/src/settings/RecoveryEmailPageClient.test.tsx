import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { recall, tellSession } from '@/auth/pageMemory';
import { accountMenuCopy } from '@/screens/account';
import { recoveryEmailCopy as copy } from '@/screens/settings/model/settingsCopy';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { signedIn } from '@/test/member-bff';
import { expectDone } from '@/done/test-support/expectDone';
import { recoveryEmailKeep } from './keptReads';
import RecoveryEmailPageClient from './RecoveryEmailPageClient';
import { offline, ok, refused, stubBff } from './test-support/memberPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn() };
});

function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  vi.mocked(useAuthSession).mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    reconsentRequired: false,
    resume: vi.fn(),
    cancel: vi.fn(),
  });
}

const READ = 'GET /api/auth/recovery-email';
const ASK = 'POST /api/auth/recovery-email/code';
const SAVE = 'POST /api/auth/recovery-email';
const DELETE = 'DELETE /api/auth/recovery-email';
const RESOLVE = 'POST /api/auth/session/resolve';

const OLD = 'old@example.com';
const NEW = 'roommate@example.com';
const CODE = '123456';
const none = ok({ status: 'NONE' });
const kept = (email = OLD) => ok({ status: 'REGISTERED', email });
const sent = ok({ success: true });
const saved = (replaced: boolean) => ok({ success: true, email: NEW, replaced });
const refusedWith = (code: string) => ok({ success: false, code, error: 'x' });

const title = () => screen.getByRole('heading', { level: 1 });
const field = (label: string) => screen.getByRole('textbox', { name: label });
const consent = () => screen.getByRole('checkbox', { name: /위 내용에 동의합니다/ });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const dialog = () => screen.getByRole('alertdialog', { name: copy.deleteConfirm.title });
const answerDialog = (name: string) =>
  fireEvent.click(within(dialog()).getByRole('button', { name }));

/** Opens the page and waits for the button its read leaves. */
async function open(replies: Parameters<typeof stubBff>[0], button: string = copy.request) {
  const calls = stubBff(replies);
  render(<RecoveryEmailPageClient />);
  await screen.findByRole('button', { name: button });
  return calls;
}
async function askFirst(address = NEW) {
  type(copy.label, address);
  fireEvent.click(consent());
  press(copy.request);
  await vi.waitFor(() => expect(screen.queryByText(copy.requesting)).toBeNull());
}
/** The focus moves in an effect, so after an answer it can come a moment later than the words. */
const expectFocus = (find: () => HTMLElement) => vi.waitFor(() => expect(find()).toHaveFocus());
async function enterCode() {
  fireEvent.change(await screen.findByRole('textbox', { name: emailCodeCopy.codeLabel }), {
    target: { value: CODE },
  });
  press(emailCodeCopy.verify);
}

/** Neither an address nor the code is in the page's address, a cookie or the browser's storage. */
function expectNothingKept() {
  const places = [
    window.location.href,
    document.cookie,
    JSON.stringify({ ...window.localStorage }),
    JSON.stringify({ ...window.sessionStorage }),
    JSON.stringify(window.history.state),
  ].join('\n');
  for (const secret of [OLD, NEW, encodeURIComponent(NEW), CODE]) {
    expect(places).not.toContain(secret);
  }
}

// The recovery address (/settings/recovery-email): a first address, a change, a delete and what each refusal leaves.
describe('RecoveryEmailPageClient', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    sessionIs('authenticated');
  });
  afterEach(() => {
    expectNothingKept();
    vi.unstubAllGlobals();
  });

  it('keeps a first address with the consent and the code sent to it', async () => {
    const calls = await open({ [READ]: [none], [ASK]: [sent], [SAVE]: [saved(false)] });
    await askFirst();
    expect(await screen.findByText(NEW)).toBeInTheDocument();
    await enterCode();

    await expectDone(copy.registered.saved);
    expect(screen.getByText(NEW)).toBeInTheDocument();
    await expectFocus(title);
    expect(calls.slice(1)).toEqual([
      { call: ASK, body: { email: NEW, consent: true } },
      { call: SAVE, body: { email: NEW, code: CODE } },
    ]);
  });

  it('stands in the account menu under its own title, also while no address is kept', async () => {
    await open({ [READ]: [none] });
    const menu = within(screen.getByRole('navigation', { name: accountMenuCopy.name }));
    expect(menu.getAllByRole('link').map((link) => link.textContent)).toEqual([
      accountMenuCopy.account,
      accountMenuCopy.password,
      copy.title,
      accountMenuCopy.devices,
      accountMenuCopy.about,
      accountMenuCopy.delete,
    ]);
    expect(menu.getByRole('link', { current: 'page' })).toHaveAccessibleName(copy.title);
  });

  it('asks for the consent before a first address is sent anywhere', async () => {
    const calls = await open({ [READ]: [none], [ASK]: [sent] });
    type(copy.label, NEW);
    // Until the box is ticked the button is off, and only a screen reader is told why (Owner 2026-12-31).
    const ask = screen.getByRole('button', { name: copy.request });
    expect(ask).toHaveAttribute('aria-disabled', 'true');
    expect(ask).toHaveAccessibleDescription(copy.consent.reason);
    press(copy.request);

    expect(consent()).toHaveFocus();
    expect(screen.getByText(copy.consent.reason)).toHaveClass('sr-only');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls).toHaveLength(1);
    act(() => field(copy.label).focus());
    press(copy.request);
    expect(consent()).toHaveFocus();
    fireEvent.click(consent());
    expect(ask).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(copy.consent.reason)).toBeNull();
    press(copy.request);
    await screen.findByRole('textbox', { name: emailCodeCopy.codeLabel });
    await expectFocus(() => field(emailCodeCopy.codeLabel));
  });

  // The words the member consents to are the ones the Owner confirmed with the third revision of the privacy policy.
  it('states the item, the purpose, the period and that refusing costs nothing else', async () => {
    await open({ [READ]: [none] });
    expect(screen.getByText('[선택] 개인정보 수집·이용 동의')).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    const details = screen.getAllByRole('definition').map((detail) => detail.textContent);
    expect(terms.map((term, index) => [term, details[index]])).toEqual([
      ['항목', '복구 이메일 주소'],
      ['목적', '이메일 찾기에서 로그인 이메일 안내'],
      ['보유 기간', '지우거나 탈퇴할 때까지'],
    ]);
    expect(consent()).not.toBeChecked();
    expect(
      screen.getByText(
        '동의하지 않아도 서비스를 이용할 수 있습니다. 이메일 찾기만 이용할 수 없습니다.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['', copy.errors.format],
    ['roommate@', copy.errors.format],
    ['student@kangwon.ac.kr', copy.errors.school],
  ])('says at the field what is wrong with %j and asks for no code', async (address, words) => {
    const calls = await open({ [READ]: [none] });
    await askFirst(address);
    expect(field(copy.label)).toHaveAccessibleDescription(expect.stringContaining(words));
    expect(field(copy.label)).toHaveFocus();
    expect(calls).toHaveLength(1);
  });

  it("says at the field that the login address or a school address the service refused can't be used", async () => {
    await open({ [READ]: [none], [ASK]: [refusedWith('AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS')] });
    await askFirst();
    await vi.waitFor(() =>
      expect(field(copy.label)).toHaveAccessibleDescription(
        expect.stringContaining(copy.errors.school),
      ),
    );
  });

  it('goes back to the address when the right code is of an address another account keeps', async () => {
    await open({
      [READ]: [none],
      [ASK]: [sent],
      [SAVE]: [refusedWith('AUTH_RECOVERY_EMAIL_IN_USE')],
    });
    await askFirst();
    await enterCode();

    const address = await screen.findByRole('textbox', { name: copy.label });
    expect(address).toHaveAccessibleDescription(expect.stringContaining(copy.errors.inUse));
    expect(address).toHaveValue(NEW);
    await expectFocus(() => address);
  });

  it('goes back from the code to the typed address, with the consent kept, to ask for another one', async () => {
    const other = 'dormmate@example.com';
    const calls = await open({ [READ]: [none], [ASK]: [sent, sent] });
    await askFirst();
    press(emailCodeCopy.help.reenter);

    expect(field(copy.label)).toHaveValue(NEW);
    expect(field(copy.label)).toHaveFocus();
    expect(consent()).toBeChecked();
    expect(screen.queryByRole('textbox', { name: emailCodeCopy.codeLabel })).toBeNull();
    type(copy.label, other);
    press(copy.request);
    expect(await screen.findByText(other)).toBeInTheDocument();
    expect(calls.slice(1)).toEqual([
      { call: ASK, body: { email: NEW, consent: true } },
      { call: ASK, body: { email: other, consent: true } },
    ]);
  });

  // The check may have kept the address already, so the way back opens again only with its answer.
  it('stays at the code while the right one is being kept', async () => {
    await open({ [READ]: [none], [ASK]: [sent], [SAVE]: [saved(false)] });
    await askFirst();
    await enterCode();
    const back = screen.getByRole('button', { name: emailCodeCopy.help.reenter });
    expect(back).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(back);

    await expectDone(copy.registered.saved);
  });

  it('says a wrong code at the code field and stays there', async () => {
    await open({
      [READ]: [none],
      [ASK]: [sent],
      [SAVE]: [refusedWith('AUTH_VERIFICATION_CODE_INVALID')],
    });
    await askFirst();
    await enterCode();
    await vi.waitFor(() =>
      expect(field(emailCodeCopy.codeLabel)).toHaveAccessibleDescription(
        expect.stringContaining(emailCodeCopy.codeInvalid),
      ),
    );
  });

  it.each([
    [
      'a request limit',
      { status: 429, body: { code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 60 } },
      'request-wait',
    ],
    ['a failed service', refused(500, 'INTERNAL'), 'request-server'],
    ['no connection', offline, 'request-network'],
  ] as const)('says that %s kept the code from being sent', async (_what, reply, notice) => {
    await open({ [READ]: [none], [ASK]: [reply] });
    await askFirst();
    expect(await screen.findByRole('alert')).toHaveTextContent(emailCodeCopy.notice[notice].title);
    expect(field(copy.label)).toHaveValue(NEW);
  });

  it('changes the address under the old one without asking the consent again', async () => {
    const calls = await open(
      { [READ]: [kept()], [ASK]: [sent], [SAVE]: [saved(true)] },
      copy.registered.change,
    );
    press(copy.registered.change);
    expect(screen.getByText(OLD)).toBeInTheDocument();
    expect(field(copy.replace.label)).toHaveFocus();
    expect(screen.queryByRole('checkbox')).toBeNull();

    type(copy.replace.label, NEW);
    press(copy.request);
    await enterCode();

    await expectDone(copy.registered.replaced);
    expect(screen.getByText(NEW)).toBeInTheDocument();
    expect(screen.queryByText(OLD)).toBeNull();
    expect(calls[1]).toEqual({ call: ASK, body: { email: NEW } });
  });

  it('goes back from the code of a change to the new address, under the old one', async () => {
    await open({ [READ]: [kept()], [ASK]: [sent] }, copy.registered.change);
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);
    await screen.findByRole('textbox', { name: emailCodeCopy.codeLabel });
    press(emailCodeCopy.help.reenter);

    expect(field(copy.replace.label)).toHaveValue(NEW);
    expect(field(copy.replace.label)).toHaveFocus();
    expect(screen.getByText(OLD)).toBeInTheDocument();
    press(copy.replace.cancel);
    expect(screen.getByRole('button', { name: copy.registered.change })).toBeInTheDocument();
  });

  it('leaves the change with the address as it was', async () => {
    const calls = await open({ [READ]: [kept()] }, copy.registered.change);
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.replace.cancel);

    expect(title()).toHaveFocus();
    expect(screen.getByText(OLD)).toBeInTheDocument();
    press(copy.registered.change);
    expect(field(copy.replace.label)).toHaveValue('');
    expect(calls).toHaveLength(1);
  });

  it('starts over with the consent when the address being changed was deleted meanwhile', async () => {
    const calls = await open(
      { [READ]: [kept()], [ASK]: [refusedWith('AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED'), sent] },
      copy.registered.change,
    );
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.deleted.title);
    await expectFocus(consent);
    expect(screen.queryByText(OLD)).toBeNull();
    expect(field(copy.label)).toHaveValue(NEW);
    fireEvent.click(consent());
    press(copy.request);
    await screen.findByRole('textbox', { name: emailCodeCopy.codeLabel });
    expect(calls.at(-1)).toEqual({ call: ASK, body: { email: NEW, consent: true } });
  });

  it('starts over with the consent when the address was deleted before its new code came back', async () => {
    const calls = await open(
      {
        [READ]: [kept()],
        [ASK]: [sent],
        [SAVE]: [refusedWith('AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED')],
      },
      copy.registered.change,
    );
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);
    await enterCode();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.deleted.title);
    await expectFocus(consent);
    expect(consent()).not.toBeChecked();
    expect(screen.queryByText(OLD)).toBeNull();
    expect(field(copy.label)).toHaveValue(NEW);
    expect(calls.map(({ call }) => call)).toEqual([READ, ASK, SAVE]);
  });

  // The delete takes the code of the change with it, so the service only says that the code is wrong.
  it('starts over with the consent when the address was deleted after its new code came', async () => {
    tellSession(signedIn() as Parameters<typeof tellSession>[0]);
    const calls = await open(
      {
        [READ]: [kept(), none],
        [ASK]: [sent],
        [SAVE]: [refusedWith('AUTH_VERIFICATION_CODE_INVALID')],
      },
      copy.registered.change,
    );
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);
    await enterCode();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.deleted.title);
    await expectFocus(consent);
    expect(consent()).not.toBeChecked();
    expect(screen.queryByText(OLD)).toBeNull();
    expect(field(copy.label)).toHaveValue(NEW);
    expect(calls.map(({ call }) => call)).toEqual([READ, ASK, SAVE, READ]);
    expect(recall(recoveryEmailKeep)).toEqual({ value: { status: 'NONE' } });
  });

  it.each([
    ['is still there', kept()],
    ['cannot be read', offline],
  ] as const)('says a wrong code of a change when the address %s', async (_what, again) => {
    await open(
      {
        [READ]: [kept(), again],
        [ASK]: [sent],
        [SAVE]: [refusedWith('AUTH_VERIFICATION_CODE_INVALID')],
      },
      copy.registered.change,
    );
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);
    await enterCode();

    await vi.waitFor(() =>
      expect(field(emailCodeCopy.codeLabel)).toHaveAccessibleDescription(
        expect.stringContaining(emailCodeCopy.codeInvalid),
      ),
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('does not show the deleted address when the page is opened again before it is read', async () => {
    tellSession(signedIn() as Parameters<typeof tellSession>[0]);
    await open(
      {
        [READ]: [kept(), new Promise(() => undefined)],
        [ASK]: [sent],
        [SAVE]: [refusedWith('AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED')],
      },
      copy.registered.change,
    );
    expect(recall(recoveryEmailKeep)).toEqual({ value: { status: 'REGISTERED', email: OLD } });
    press(copy.registered.change);
    type(copy.replace.label, NEW);
    press(copy.request);
    await enterCode();
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.deleted.title);

    cleanup();
    render(<RecoveryEmailPageClient />);
    expect(screen.queryByText(OLD)).toBeNull();
    expect(field(copy.label)).toHaveValue('');
  });

  it('deletes the address after asking once and goes back to the empty form', async () => {
    const calls = await open({ [READ]: [kept()], [DELETE]: [sent] }, copy.registered.delete);
    press(copy.registered.delete);
    answerDialog(copy.deleteConfirm.cancel);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls).toHaveLength(1);

    press(copy.registered.delete);
    answerDialog(copy.deleteConfirm.confirm);
    await expectDone(copy.deleted);
    await expectFocus(title);
    expect(field(copy.label)).toHaveValue('');
    expect(consent()).not.toBeChecked();
    expect(screen.queryByText(OLD)).toBeNull();
  });

  it('keeps the title focused after an address kept a moment ago is deleted', async () => {
    await open({ [READ]: [none], [ASK]: [sent], [SAVE]: [saved(false)], [DELETE]: [sent] });
    await askFirst();
    await enterCode();
    await expectDone(copy.registered.saved);
    press(copy.registered.delete);
    answerDialog(copy.deleteConfirm.confirm);

    await expectDone(copy.deleted);
    await expectFocus(title);
  });

  it('says so when the delete failed and takes another try', async () => {
    await open({ [READ]: [kept()], [DELETE]: [offline, sent] }, copy.registered.delete);
    press(copy.registered.delete);
    answerDialog(copy.deleteConfirm.confirm);
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.deleteConfirm.failed.title);
    await expectFocus(() => screen.getByRole('alert'));
    expect(screen.getByText(OLD)).toBeInTheDocument();

    press(copy.registered.delete);
    answerDialog(copy.deleteConfirm.confirm);
    await expectDone(copy.deleted);
  });

  it('shows no form until the read answers, and reads again after a failure', async () => {
    let fail = () => {};
    const pending = new Promise<typeof none>((resolve) => {
      fail = () => resolve(refused(500, 'X'));
    });
    stubBff({ [READ]: [pending, none] });
    render(<RecoveryEmailPageClient />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(await screen.findByText(copy.load.loading.title)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    fail();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.load.failed.title);
    press(copy.load.failed.retry);
    expect(await screen.findByRole('textbox', { name: copy.label })).toBeInTheDocument();
  });

  describe.each([
    ['AUTH_RECONSENT_REQUIRED', 403, '/reconsent?next=%2Fsettings%2Frecovery-email'],
    ['AUTH_REQUIRED', 401, '/login?next=%2Fsettings%2Frecovery-email'],
  ])('refused as %s', (code, status, path) => {
    const away = refused(status, code);
    const signedOut = () => ({ [RESOLVE]: [ok({ status: 'unauthenticated' })] });
    const expectSentAway = () => vi.waitFor(() => expect(mockReplace).toHaveBeenCalledWith(path));

    it('sends the member away from the read, to come back here', async () => {
      stubBff({ [READ]: [away], ...signedOut() });
      render(<RecoveryEmailPageClient />);
      await expectSentAway();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('sends the member away from the code request', async () => {
      await open({ [READ]: [none], [ASK]: [away], ...signedOut() });
      await askFirst();
      await expectSentAway();
    });

    it('sends the member away from the code check', async () => {
      await open({ [READ]: [none], [ASK]: [sent], [SAVE]: [away], ...signedOut() });
      await askFirst();
      await enterCode();
      await expectSentAway();
    });

    it('sends the member away from the delete', async () => {
      await open({ [READ]: [kept()], [DELETE]: [away], ...signedOut() }, copy.registered.delete);
      press(copy.registered.delete);
      answerDialog(copy.deleteConfirm.confirm);
      await expectSentAway();
    });
  });

  it('sends a visitor who is not signed in to the login and reads nothing', () => {
    sessionIs('unauthenticated');
    const calls = stubBff({});
    const { container } = render(<RecoveryEmailPageClient />);
    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsettings%2Frecovery-email');
    expect(container).toBeEmptyDOMElement();
    expect(calls).toEqual([]);
  });
});
