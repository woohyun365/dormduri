import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { expectDone } from '@/done/test-support/expectDone';
import { makeCurrentUser } from '@/test/current-user';
import BasicsCorrectionPageClient from './BasicsCorrectionPageClient';
import { offline, ok, refused, stubBff } from './test-support/memberPage';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn() };
});

const ME = 'GET /api/users/me';
const BASICS = 'GET /api/users/me/profile-basics';
const SAVE = 'PATCH /api/users/me/profile-basics';
const OPEN = { campusBlock: null, genderBlock: null };

const names = {
  campus: { label: '캠퍼스', question: '캠퍼스를 정정할까요?', now: '춘천캠퍼스' },
  gender: { label: '성별', question: '성별을 정정할까요?', now: '여성' },
} as const;
type Field = keyof typeof names;

const picker = (name: string) => screen.getByRole('combobox', { name });
const submit = () => {
  const button = screen.getByRole('button', { name: '정정하기' });
  button.focus();
  fireEvent.click(button);
};
function pick(name: string, option: string) {
  fireEvent.click(picker(name));
  fireEvent.click(screen.getByRole('option', { name: option }));
}
const question = (field: Field) => screen.getByRole('alertdialog', { name: names[field].question });
const confirm = (field: Field) =>
  fireEvent.click(within(question(field)).getByRole('button', { name: '정정하기' }));

async function open(field: Field, replies: Parameters<typeof stubBff>[0] = {}) {
  const calls = stubBff({ [ME]: [ok(makeCurrentUser())], [BASICS]: [ok(OPEN)], ...replies });
  render(<BasicsCorrectionPageClient field={field} />);
  await screen.findByText(names[field].now);
  return calls;
}

// The corrections an operator opens (/me/profile/campus, /me/profile/gender): one new value, a college with a new campus,
// the question, and the save.
describe('BasicsCorrectionPageClient', () => {
  beforeEach(() => {
    vi.mocked(useAuthSession).mockReturnValue({
      user: null,
      status: 'authenticated',
      isLoading: false,
      reconsentRequired: false,
      resume: vi.fn(),
      cancel: vi.fn(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('saves the gender after the question and shows it with the focus on the title', async () => {
    const calls = await open('gender', {
      [SAVE]: [ok(makeCurrentUser({ user: { gender: 'M' } }))],
    });
    submit();
    expect(picker('성별')).toHaveAccessibleDescription(/지금 성별과 같아요/);
    expect(picker('성별')).toHaveFocus();
    pick('성별', '남성');
    submit();
    expect(question('gender')).toHaveTextContent("'남성'으로 정정해요.");
    confirm('gender');

    await expectDone('성별을 정정했어요');
    expect(calls.at(-1)).toEqual({ call: SAVE, body: { gender: 'M' } });
    expect(screen.getByText('남성')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('asks for a college of the new campus and saves both', async () => {
    const calls = await open('campus', {
      [SAVE]: [
        ok(
          makeCurrentUser({
            user: { campus: 'SAMCHEOK' },
            academicIdentity: { collegeCode: 'SAMCHEOK_ENGINEERING' },
          }),
        ),
      ],
    });
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    pick('캠퍼스', '삼척캠퍼스');
    submit();
    expect(picker('새 캠퍼스의 단과대')).toHaveAccessibleDescription(
      /새 캠퍼스의 단과대를 선택해 주세요/,
    );
    expect(picker('새 캠퍼스의 단과대')).toHaveFocus();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    pick('새 캠퍼스의 단과대', '공학대');
    submit();
    expect(question('campus')).toHaveTextContent("'삼척캠퍼스 공학대'로 정정해요.");
    confirm('campus');

    await expectDone('캠퍼스를 정정했어요');
    expect(calls.at(-1)).toEqual({
      call: SAVE,
      body: { campus: 'SAMCHEOK', collegeCode: 'SAMCHEOK_ENGINEERING' },
    });
    expect(screen.getByText('삼척캠퍼스')).toBeInTheDocument();
  });

  it('forgets the college when another campus is picked, and needs none for the campus now', async () => {
    await open('campus');
    pick('캠퍼스', '삼척캠퍼스');
    pick('새 캠퍼스의 단과대', '공학대');
    pick('캠퍼스', '도계캠퍼스');
    expect(picker('새 캠퍼스의 단과대')).not.toHaveTextContent('공학대');
    pick('캠퍼스', '춘천캠퍼스');
    expect(screen.queryByRole('combobox', { name: '새 캠퍼스의 단과대' })).toBeNull();
    submit();
    expect(picker('캠퍼스')).toHaveAccessibleDescription(/지금 캠퍼스와 같아요/);
  });

  it.each([
    ['OPERATOR_GRANT_REQUIRED', '고객센터에 문의하면 정정할 수 있어요.'],
    [
      'CURRENT_SEASON_REGISTRATION_LOCK',
      /참여를 거두거나 이번 학기 일정이 모두 끝나면 정정할 수 있어요/,
    ],
  ])('shows why in the form place when the read says %s', async (genderBlock, words) => {
    await open('gender', { [BASICS]: [ok({ ...OPEN, genderBlock })] });

    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts the reason in the form place when the chance is gone at the save', async () => {
    await open('gender', { [SAVE]: [refused(409, 'PROFILE_BASICS_GRANT_REQUIRED')] });
    pick('성별', '남성');
    submit();
    confirm('gender');

    expect(await screen.findByRole('alert')).toHaveTextContent('직접 정정할 수 없어요');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('asks for another college when the picked one is closed, and keeps the form after a failure', async () => {
    await open('campus', {
      [SAVE]: [refused(422, 'ACADEMIC_COLLEGE_UNAVAILABLE'), offline],
    });
    pick('캠퍼스', '삼척캠퍼스');
    pick('새 캠퍼스의 단과대', '공학대');
    submit();
    confirm('campus');
    await vi.waitFor(() =>
      expect(picker('새 캠퍼스의 단과대')).toHaveAccessibleDescription(/선택할 수 없는 단과대예요/),
    );
    await vi.waitFor(() => expect(picker('새 캠퍼스의 단과대')).toHaveFocus());

    pick('새 캠퍼스의 단과대', '인문사회대');
    submit();
    confirm('campus');
    expect(await screen.findByRole('alert')).toHaveTextContent('정정하지 못했어요');
    expect(picker('캠퍼스')).toHaveTextContent('삼척캠퍼스');
  });
});
