import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { makeCurrentUser } from '@/test/current-user';
import CorrectionPageClient from './CorrectionPageClient';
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
const saved = (academicIdentity: Parameters<typeof makeCurrentUser>[0] = {}) =>
  ok({
    currentUser: makeCurrentUser(academicIdentity),
    mutation: {
      displayIdentity: { attempted: false, changed: false, noOpReason: null },
      academicIdentity: { attempted: true, changed: true, noOpReason: null },
    },
  });

const names = {
  college: { label: '단과대', question: '단과대를 정정할까요?', now: 'IT대' },
  birthYear: { label: '출생연도', question: '출생연도를 정정할까요?', now: '2004년' },
} as const;
type Field = keyof typeof names;

const picker = (field: Field) => screen.getByRole('combobox', { name: names[field].label });
/** A press as in a browser: the button takes the focus before the click. */
const submit = () => {
  const button = screen.getByRole('button', { name: '정정하기' });
  button.focus();
  fireEvent.click(button);
};

async function open(field: Field, replies: Parameters<typeof stubBff>[0]) {
  const calls = stubBff(replies);
  render(<CorrectionPageClient field={field} />);
  await screen.findByText(names[field].now);
  return calls;
}

function pick(field: Field, option: string) {
  fireEvent.click(picker(field));
  fireEvent.click(screen.getByRole('option', { name: option }));
}

function confirm(field: Field) {
  const dialog = screen.getByRole('alertdialog', { name: names[field].question });
  fireEvent.click(within(dialog).getByRole('button', { name: '정정하기' }));
}

// The corrections (/me/profile/college, /me/profile/birth-year): one new value, the question, and the save that takes
// both values.
describe('CorrectionPageClient', () => {
  beforeEach(() => sessionIs('authenticated'));
  afterEach(() => vi.unstubAllGlobals());

  it('starts with the value now and asks for another one before the question', async () => {
    const calls = await open('college', { [ME]: [ok(makeCurrentUser())] });

    expect(picker('college')).toHaveTextContent('IT대');
    submit();
    expect(picker('college')).toHaveAccessibleDescription(/지금 단과대와 같아요/);
    expect(picker('college')).toHaveFocus();
    pick('college', '간호대');
    expect(picker('college')).not.toHaveAccessibleDescription(/지금 단과대와 같아요/);
    pick('college', 'IT대');
    submit();
    expect(picker('college')).toHaveAccessibleDescription(/지금 단과대와 같아요/);
    expect(picker('college')).toHaveFocus();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('saves the college after the question, shows it and moves the focus to the title', async () => {
    const calls = await open('college', {
      [ME]: [ok(makeCurrentUser()), ok(makeCurrentUser())],
      [SAVE]: [saved({ academicIdentity: { collegeCode: 'CHUNCHEON_NURSING' } })],
    });
    pick('college', '간호대');
    submit();
    expect(calls).toHaveLength(1);
    confirm('college');

    expect(await screen.findByText('단과대를 정정했어요.')).toBeInTheDocument();
    expect(calls.at(-1)).toEqual({
      call: SAVE,
      body: { academicIdentity: { collegeCode: 'CHUNCHEON_NURSING', birthYear: 2004 } },
    });
    expect(screen.getByText('간호대')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  // Another tab corrected the college after this page read the member: the birth year's save must not put it back.
  it('sends the value it does not correct as the service holds it at the save', async () => {
    const elsewhere = { academicIdentity: { collegeCode: 'CHUNCHEON_NURSING' as const } };
    const calls = await open('birthYear', {
      [ME]: [ok(makeCurrentUser()), ok(makeCurrentUser(elsewhere))],
      [SAVE]: [saved({ academicIdentity: { ...elsewhere.academicIdentity, birthYear: 2005 } })],
    });
    pick('birthYear', '2005년');
    submit();
    confirm('birthYear');

    expect(await screen.findByText('출생연도를 정정했어요.')).toBeInTheDocument();
    expect(calls.at(-1)?.body).toEqual({
      academicIdentity: { collegeCode: 'CHUNCHEON_NURSING', birthYear: 2005 },
    });
  });

  it('saves nothing when the member could not be read again', async () => {
    const calls = await open('birthYear', { [ME]: [ok(makeCurrentUser()), offline] });
    pick('birthYear', '2005년');
    submit();
    confirm('birthYear');

    expect(await screen.findByRole('alert')).toHaveTextContent('정정하지 못했어요');
    await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    expect(picker('birthYear')).toHaveTextContent('2005년');
    expect(calls.some(({ call }) => call === SAVE)).toBe(false);
  });

  it('keeps the form for another try when the saves came too often', async () => {
    await open('college', {
      [ME]: [ok(makeCurrentUser()), ok(makeCurrentUser())],
      [SAVE]: [refused(429, 'TOO_MANY_REQUESTS')],
    });
    pick('college', '간호대');
    submit();
    confirm('college');

    expect(await screen.findByRole('alert')).toHaveTextContent('정정하지 못했어요');
    expect(picker('college')).toHaveTextContent('간호대');
  });

  it('puts the reason in the form place when the service will not take the correction', async () => {
    await open('college', {
      [ME]: [ok(makeCurrentUser()), ok(makeCurrentUser())],
      [SAVE]: [refused(409, 'ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED')],
    });
    pick('college', '간호대');
    submit();
    confirm('college');

    expect(await screen.findByRole('alert')).toHaveTextContent('이번 학년도 정정을 이미 했어요.');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('asks for another college when the picked one is not open', async () => {
    await open('college', {
      [ME]: [ok(makeCurrentUser()), ok(makeCurrentUser())],
      [SAVE]: [refused(422, 'ACADEMIC_COLLEGE_UNAVAILABLE')],
    });
    pick('college', '간호대');
    submit();
    confirm('college');

    await vi.waitFor(() =>
      expect(picker('college')).toHaveAccessibleDescription(/선택할 수 없는 단과대예요/),
    );
    await vi.waitFor(() => expect(picker('college')).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows a hold it read first without an alert and without moving the focus', async () => {
    await open('birthYear', {
      [ME]: [
        ok(
          makeCurrentUser({
            capabilities: {
              academicIdentityEditUnavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
            },
          }),
        ),
      ],
    });

    expect(screen.getByText('시즌 등록 중에는 정정할 수 없어요.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
  });
});
