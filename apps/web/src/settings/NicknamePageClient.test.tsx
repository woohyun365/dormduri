import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { makeCurrentUser } from '@/test/current-user';
import { expectDone } from '@/done/test-support/expectDone';
import NicknamePageClient from './NicknamePageClient';
import { offline, ok, refused, stubBff } from './test-support/memberPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn() };
});

const cancel = vi.fn();
function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  vi.mocked(useAuthSession).mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    reconsentRequired: false,
    resume: vi.fn(),
    cancel,
  });
}

const ME = 'GET /api/users/me';
const SAVE = 'PATCH /api/users/me';
const CHECK = 'POST /api/users/me/nickname/check';
const available = ok({ result: 'AVAILABLE' });
const noOp = { attempted: false, changed: false, noOpReason: null };

const field = () => screen.getByRole('textbox', { name: '닉네임' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const dialog = () => screen.getByRole('alertdialog', { name: '닉네임을 바꿀까요?' });
const confirm = () => fireEvent.click(within(dialog()).getByRole('button', { name: '바꾸기' }));

async function open(replies: Parameters<typeof stubBff>[0]) {
  const calls = stubBff(replies);
  render(<NicknamePageClient />);
  // The member is read: the form holds the nickname now, or the page says why it is held.
  await vi.waitFor(() =>
    expect(screen.queryByDisplayValue('곰두리') ?? screen.queryByText('곰두리')).not.toBeNull(),
  );
  return calls;
}

/** Up to the open question: typed, and '바꾸기', which checks it first. */
async function ask(value = '감자두리') {
  type(value);
  press('바꾸기');
  await screen.findByRole('alertdialog');
}

// The nickname change (/me/nickname): the check before the question, the save, and what each refusal leaves.
describe('NicknamePageClient', () => {
  beforeEach(() => sessionIs('authenticated'));
  afterEach(() => vi.unstubAllGlobals());

  it('asks the service for a nickname only in a form the rule accepts', async () => {
    const calls = await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [available] });

    type('곰');
    press('바꾸기');
    expect(field()).toHaveAccessibleDescription(/2~8자를 써 주세요/);
    expect(field()).toHaveFocus();
    expect(calls).toHaveLength(1);

    type('감자두리');
    press('바꾸기');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(calls[1]).toEqual({ call: CHECK, body: { nickname: '감자두리' } });
  });

  it.each([
    ['ALREADY_TAKEN', '이미 사용 중인 닉네임이에요.'],
    ['SAME_AS_CURRENT', '지금 닉네임과 같아요.'],
    ['MODERATION_REJECTED', '쓸 수 없는 닉네임이에요.'],
  ])(
    'says at the field why the check refused %s and puts the focus there',
    async (reason, words) => {
      await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [ok({ result: 'REJECTED', reason })] });

      type('감자두리');
      screen.getByRole('button', { name: '바꾸기' }).focus();
      press('바꾸기');

      await vi.waitFor(() =>
        expect(field()).toHaveAccessibleDescription(expect.stringContaining(words)),
      );
      await vi.waitFor(() => expect(field()).toHaveFocus());
      expect(screen.queryByRole('alertdialog')).toBeNull();
    },
  );

  it('drops the answer about a nickname the member typed over', async () => {
    let answer = (_reply: ReturnType<typeof ok>) => {};
    await open({
      [ME]: [ok(makeCurrentUser())],
      [CHECK]: [new Promise((resolve) => (answer = resolve))],
    });

    type('감자두리');
    press('바꾸기');
    type('감자바우');
    answer(available);
    await new Promise((resolve) => setTimeout(resolve));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(field()).toHaveValue('감자바우');
  });

  it('shows on the button that the check runs and takes no second press meanwhile', async () => {
    let answer = (_reply: ReturnType<typeof ok>) => {};
    const calls = await open({
      [ME]: [ok(makeCurrentUser())],
      [CHECK]: [new Promise((resolve) => (answer = resolve))],
    });
    const submit = screen.getByRole('button', { name: '바꾸기' });

    type('감자두리');
    press('바꾸기');
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    press('바꾸기');
    answer(available);

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(calls.filter(({ call }) => call === CHECK)).toHaveLength(1);
  });

  it('checks again the nickname typed after a question was put away', async () => {
    const calls = await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [available, available] });
    await ask();
    fireEvent.click(within(dialog()).getByRole('button', { name: '취소' }));
    await ask('감자바우');

    expect(calls.at(-1)).toEqual({ call: CHECK, body: { nickname: '감자바우' } });
    expect(dialog()).toHaveTextContent("'감자바우'로");
  });

  it('empties the field and keeps the focus in it', async () => {
    await open({ [ME]: [ok(makeCurrentUser())] });
    press('닉네임 지우기');
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
  });

  it.each([
    ['did not reach the service', offline],
    ['came too often', refused(429, 'TOO_MANY_REQUESTS')],
  ])('says a check that %s could not be made and takes another try', async (_name, reply) => {
    await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [reply, available] });
    type('감자두리');
    press('바꾸기');

    expect(await screen.findByRole('alert')).toHaveTextContent('닉네임을 확인하지 못했어요');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    press('바꾸기');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('saves only after the question, shows the new nickname and moves the focus to the title', async () => {
    const changed = makeCurrentUser({
      displayIdentity: { nickname: '감자두리', nicknameChangedAt: '2026-12-21T03:00:00.000Z' },
      capabilities: { displayIdentityEditUnavailableReasons: ['NICKNAME_COOLDOWN_ACTIVE'] },
    });
    const calls = await open({
      [ME]: [ok(makeCurrentUser())],
      [CHECK]: [available],
      [SAVE]: [
        ok({
          currentUser: changed,
          mutation: {
            displayIdentity: { attempted: true, changed: true, noOpReason: null },
            academicIdentity: noOp,
          },
        }),
      ],
    });
    await ask();
    expect(dialog()).toHaveTextContent("'감자두리'로 바꾸면 30일 동안 다시 바꿀 수 없어요.");
    expect(calls.some(({ call }) => call === SAVE)).toBe(false);

    confirm();

    await expectDone('닉네임을 바꿨어요', '1월 20일부터 다시 바꿀 수 있어요.');
    expect(screen.getByText('1월 20일부터 다시 바꿀 수 있어요.')).toBeVisible();
    expect(calls.at(-1)).toEqual({
      call: SAVE,
      body: { displayIdentity: { nickname: '감자두리' } },
    });
    expect(screen.getByText('감자두리')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('keeps the nickname when the question is put away', async () => {
    const calls = await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [available] });
    await ask();

    fireEvent.click(within(dialog()).getByRole('button', { name: '취소' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(field()).toHaveValue('감자두리');
    expect(calls.some(({ call }) => call === SAVE)).toBe(false);
  });

  it('goes back to the field when the nickname was taken meanwhile', async () => {
    await open({
      [ME]: [ok(makeCurrentUser())],
      [CHECK]: [available],
      [SAVE]: [refused(409, 'NICKNAME_ALREADY_TAKEN')],
    });
    await ask();
    confirm();

    await vi.waitFor(() =>
      expect(field()).toHaveAccessibleDescription(/이미 사용 중인 닉네임이에요/),
    );
    await vi.waitFor(() => expect(field()).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('reads the member again when the nickname is held and says why in the form place', async () => {
    const held = makeCurrentUser({
      displayIdentity: { nicknameChangedAt: '2026-12-10T03:00:00.000Z' },
      capabilities: { displayIdentityEditUnavailableReasons: ['NICKNAME_COOLDOWN_ACTIVE'] },
    });
    await open({
      [ME]: [ok(makeCurrentUser()), ok(held)],
      [CHECK]: [available],
      [SAVE]: [refused(409, 'NICKNAME_COOLDOWN_ACTIVE')],
    });
    await ask();
    confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('1월 9일부터 바꿀 수 있어요.');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it.each([
    ['the save did not reach the service', { [SAVE]: [offline] }],
    ['the service failed', { [SAVE]: [refused(500, 'INTERNAL')] }],
    ['the saves came too often', { [SAVE]: [refused(429, 'TOO_MANY_REQUESTS')] }],
    [
      'the reason could not be read',
      {
        [SAVE]: [refused(409, 'NICKNAME_LOCKED_BY_SEASON')],
        [ME]: [ok(makeCurrentUser()), offline],
      },
    ],
  ])(
    'keeps the form for another try with the focus on the alert when %s',
    async (_name, replies) => {
      await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [available], ...replies });
      await ask();
      confirm();

      expect(await screen.findByRole('alert')).toHaveTextContent('닉네임을 바꾸지 못했어요');
      await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
      expect(field()).toHaveValue('감자두리');
    },
  );

  it('moves the focus to why the check failed, with the nickname kept', async () => {
    await open({ [ME]: [ok(makeCurrentUser())], [CHECK]: [refused(500, 'INTERNAL')] });
    type('감자두리');
    press('바꾸기');

    expect(await screen.findByRole('alert')).toHaveTextContent('닉네임을 확인하지 못했어요');
    await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    expect(field()).toHaveValue('감자두리');
  });

  it('says a hold it read first without an alert and without moving the focus', async () => {
    await open({
      [ME]: [
        ok(
          makeCurrentUser({
            capabilities: {
              displayIdentityEditUnavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
            },
          }),
        ),
      ],
    });

    expect(screen.getByText('시즌 등록 중에는 닉네임을 바꿀 수 없어요')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
  });

  it('sends a save refused by the reconsent gate to the reconsent screen that comes back here', async () => {
    await open({
      [ME]: [ok(makeCurrentUser())],
      [CHECK]: [available],
      [SAVE]: [refused(403, 'AUTH_RECONSENT_REQUIRED')],
    });
    await ask();
    confirm();

    await vi.waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/reconsent?next=%2Fme%2Fnickname'),
    );
  });
});
