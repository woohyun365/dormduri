import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import '@/styles/authFont';
import type { RegisterResult } from '../components/PreviewStep';
import type { FindingRoommates } from '../components/RegisteredStep';
import { TermProfileRegistration } from '../components/TermProfileRegistration';
import { INTRO_MAX_LENGTH, withAnswers } from '../model/answers';
import { previewCopy, registeredCopy, registrationCopy, reviewCopy } from '../model/copy';
import { startRegistration, type RegistrationDraft } from '../model/registration';
import { dormitories, fullAnswers, lastTermAnswers, noAnswers, term } from './fixtures';

// The registration of a term's profile at each kind of question, in order, then what a member finds who left it halfway or
// registered in an earlier term. Every story is the whole registration opened at one place: an answer can be pressed, and
// the next question comes. The product follows the OS color setting; here light is the default and dark has its own story.
const at = (
  place: RegistrationDraft['place'],
  answers: RegistrationDraft['answers'] = fullAnswers,
): RegistrationDraft => ({ answers, place, answeredBefore: false, returnTo: null });

/** The answers up to a question that is asked for the first time. */
const upTo = { ...noAnswers, dormitoryId: 'dasan', grade: '3' } as const;

const meta = {
  title: 'TermProfile/Page/Registration',
  component: TermProfileRegistration,
  tags: ['autodocs', 'knu-layer'],
  parameters: { layout: 'fullscreen' },
  args: {
    term,
    dormitories,
    draft: startRegistration(noAnswers),
    onDraftChange: fn(),
    onLeave: fn(),
    member: { nickname: '고요한새벽', age: 22, bear: 'plain' },
    finding: { from: '1월 26일' } as FindingRoommates,
    onRegister: async (): Promise<RegisterResult> => 'registered',
    onPublish: async (): Promise<'done' | 'failed' | 'network'> => 'done',
    onLater: fn(),
    palette: 'light',
  },
} satisfies Meta<typeof TermProfileRegistration>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Dormitory: Story = { name: '기숙사 · 고르기 전' };
export const DormitoryPicked: Story = {
  name: '기숙사 · 고름',
  args: { draft: at('dormitory', upTo) },
};
export const DormitoryDark: Story = {
  ...DormitoryPicked,
  name: '기숙사 · 고름 · dark',
  args: { ...DormitoryPicked.args, palette: 'dark' },
};

export const Grade: Story = {
  name: '학년',
  args: { draft: at('grade', { ...upTo, grade: null }) },
};

export const Habit: Story = { name: '생활 습관 · 처음 물음', args: { draft: at('bedtime', upTo) } };
export const HabitDark: Story = {
  ...Habit,
  name: '생활 습관 · 처음 물음 · dark',
  args: { ...Habit.args, palette: 'dark' },
};
export const HabitAnswered: Story = {
  name: '생활 습관 · 이미 답이 있음',
  args: { draft: at('bedtime') },
};
export const HabitPressed: Story = {
  name: '생활 습관 · 키보드로 고름',
  args: { draft: at('bedtime', upTo) },
  play: async ({ canvas }) => {
    canvas.getAllByRole('radio')[0]!.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await expect(canvas.getAllByRole('radio')[2]).toBeChecked();
    await expect(canvas.getByRole('button', { name: registrationCopy.next })).toBeVisible();
  },
};
export const ManyAnswers: Story = {
  name: '생활 습관 · 답 여섯',
  args: { draft: at('wakeTime', withAnswers(upTo, { lifestyle: { bedtime: '24_02' } })) },
};
export const Drinking: Story = {
  name: '생활 습관 · 술',
  args: { draft: at('drinkingFrequency') },
};

export const Wish: Story = {
  name: '바라는 것',
  args: {
    draft: at(
      'indoorEatingTolerance',
      withAnswers(fullAnswers, { lifestyle: { indoorEatingTolerance: null } }),
    ),
  },
};
export const WishAnswered: Story = {
  name: '바라는 것 · 이미 답이 있음',
  args: { draft: at('indoorEatingTolerance') },
};
export const WishDark: Story = {
  ...WishAnswered,
  name: '바라는 것 · 이미 답이 있음 · dark',
  args: { ...WishAnswered.args, palette: 'dark' },
};

export const ImportantTopics: Story = {
  name: '중요한 것 · 둘 고름',
  args: { draft: at('importantTopics') },
};
export const ImportantTopicsDark: Story = {
  ...ImportantTopics,
  name: '중요한 것 · 둘 고름 · dark',
  args: { ...ImportantTopics.args, palette: 'dark' },
};
export const ImportantTopicsBothMustMatch: Story = {
  name: '중요한 것 · 스위치 둘',
  args: {
    draft: at(
      'importantTopics',
      withAnswers(fullAnswers, { lifestyle: { cleanExpectation: 'BASIC' } }),
    ),
  },
};
export const ImportantTopicsNone: Story = {
  name: '중요한 것 · 고르기 전',
  args: {
    draft: at('importantTopics', { ...fullAnswers, importantTopics: [], mustMatchTopics: [] }),
  },
};

export const Mbti: Story = {
  name: 'MBTI',
  args: { draft: at('mbti', { ...fullAnswers, mbti: null }) },
};
export const MbtiAnswered: Story = {
  name: 'MBTI · 이미 답이 있음',
  args: { draft: at('mbti') },
};

export const Intro: Story = { name: '소개', args: { draft: at('intro') } };
export const IntroDark: Story = {
  ...Intro,
  name: '소개 · dark',
  args: { ...Intro.args, palette: 'dark' },
};
export const IntroEmpty: Story = {
  name: '소개 · 쓰기 전',
  args: { draft: at('intro', { ...fullAnswers, intro: '' }) },
};
export const IntroLong: Story = {
  name: '소개 · 100자',
  args: {
    draft: at('intro', {
      ...fullAnswers,
      intro: '가나다라마 바사아자 '.repeat(10).slice(0, INTRO_MAX_LENGTH),
    }),
  },
};

export const Resume: Story = {
  name: '나갔다 돌아옴',
  args: { draft: at('cleanLevel'), resumed: true },
};
export const ResumeDark: Story = {
  ...Resume,
  name: '나갔다 돌아옴 · dark',
  args: { ...Resume.args, palette: 'dark' },
};

export const LastTerm: Story = {
  name: '지난 답이 있음 · 모아 보기',
  args: {
    draft: {
      answers: { ...lastTermAnswers, dormitoryId: 'dasan', grade: '3' },
      place: 'review',
      answeredBefore: true,
      returnTo: null,
    },
  },
};
export const LastTermDark: Story = {
  ...LastTerm,
  name: '지난 답이 있음 · 모아 보기 · dark',
  args: { ...LastTerm.args, palette: 'dark' },
};
// Opened at the question and not by a press, as a question reached by one slides in and is measured on its way.
export const LastTermEditing: Story = {
  name: '지난 답이 있음 · 하나 고치기',
  args: { draft: { ...LastTerm.args!.draft!, place: 'cleanLevel', returnTo: 'review' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: registrationCopy.next })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: reviewCopy.confirm })).toBeNull();
  },
};

const register: NonNullable<Story['play']> = async ({ canvas }) => {
  await userEvent.click(canvas.getByRole('button', { name: previewCopy.register }));
  const dialog = await screen.findByRole('alertdialog');
  await userEvent.click(within(dialog).getByRole('button', { name: previewCopy.register }));
};

export const Preview: Story = { name: '이렇게 보여요', args: { draft: at('end') } };
export const PreviewDark: Story = {
  ...Preview,
  name: '이렇게 보여요 · dark',
  args: { ...Preview.args, palette: 'dark' },
};
export const PreviewNoIntro: Story = {
  name: '이렇게 보여요 · 소개 없음',
  args: { draft: at('end', { ...fullAnswers, intro: '' }) },
};
export const PreviewLongIntro: Story = {
  name: '이렇게 보여요 · 소개 100자',
  args: {
    draft: at('end', {
      ...fullAnswers,
      intro: '가나다라마 바사아자 '.repeat(10).slice(0, INTRO_MAX_LENGTH),
    }),
  },
};
export const PreviewAsking: Story = {
  ...Preview,
  name: '이렇게 보여요 · 기숙사를 한 번 더 물음',
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: previewCopy.register }));
    await expect(await screen.findByRole('alertdialog')).toBeVisible();
  },
};
export const PreviewRegistering: Story = {
  name: '이렇게 보여요 · 만드는 중',
  args: { ...Preview.args, onRegister: () => new Promise(() => undefined) },
  play: register,
};
export const RegisterNetwork: Story = {
  name: '만들지 못함 · 연결 끊김',
  args: { ...Preview.args, onRegister: async () => 'network' },
  play: register,
};
export const RegisterDormitoryGone: Story = {
  name: '만들지 못함 · 기숙사가 없어짐',
  // The one picked has left the list. Opened there for the same reason as one answer put right.
  args: { ...Preview.args, dormitories: dormitories.slice(1) },
};

export const RegisterDormitoryGoneDark: Story = {
  ...RegisterDormitoryGone,
  name: '만들지 못함 · 기숙사가 없어짐 · dark',
  args: { ...RegisterDormitoryGone.args, palette: 'dark' },
};

export const Answers: Story = { name: '답 고치기', args: { draft: at('answers') } };

export const Registered: Story = {
  name: '만들었음 · 시작 전',
  args: { ...Preview.args },
  play: register,
};
export const RegisteredDark: Story = {
  ...Registered,
  name: '만들었음 · 시작 전 · dark',
  args: { ...Registered.args, palette: 'dark' },
};
export const RegisteredOpen: Story = {
  ...Registered,
  name: '만들었음 · 룸메이트를 찾는 중',
  args: { ...Registered.args, finding: 'open' },
};
export const Publishing: Story = {
  name: '만들었음 · 공개하는 중',
  args: { ...Registered.args, onPublish: () => new Promise(() => undefined) },
  play: async (context) => {
    await register(context);
    await userEvent.click(
      await context.canvas.findByRole('button', { name: registeredCopy.publishOn('1월 26일') }),
    );
  },
};
export const PublishNetwork: Story = {
  ...Publishing,
  name: '공개하지 못함 · 연결 끊김',
  args: { ...Registered.args, onPublish: async () => 'network' },
};
