import {
  formatLifestyleFieldName,
  formatLifestyleOptionLabel,
  type LifestyleData,
  type LifestyleDisplayField,
  type PublicProfileCompatibilityAxisId,
} from '@repo/profile-contract';
import { buildPublicProfileCompatibility, perspectiveMatchScore } from '@repo/profile-util';
import { comparePairs, exampleViewer } from './demoData';

// What the drawn screens of the service show (components/ExampleScreen.tsx): invented people, and the
// service's own comparison of their answers with the example visitor's. The bars, their order and the
// marks come from the scoring the service uses, so the example cannot promise a match it would not
// give. No score is written out as a number (README, 콘텐츠 규칙).

export type ExampleFace = 'pajama' | 'headphones' | 'box' | 'shelf';

interface ExamplePerson {
  readonly name: string;
  readonly face: ExampleFace;
  /** The two answers under the name. */
  readonly shown: readonly [LifestyleDisplayField, LifestyleDisplayField];
  readonly answers: LifestyleData;
}

// Each person is the visitor's answers with the ones that differ.
const people = [
  {
    name: '새벽의룸메',
    face: 'box',
    shown: ['bedtime', 'earphoneUsage'],
    answers: { ...exampleViewer, temperatureSensitivity: 'COLD' },
  },
  {
    name: '책읽는밤',
    face: 'headphones',
    shown: ['bedtime', 'relationshipStyle'],
    answers: {
      ...exampleViewer,
      wakeTime: '09_10',
      screenUsage: 'NONE',
      phoneBehavior: 'OFTEN',
      temperatureSensitivity: 'NORMAL',
      relationshipStyle: 'CLOSE',
    },
  },
  {
    name: '고요한오후',
    face: 'shelf',
    shown: ['bedtime', 'temperatureSensitivity'],
    answers: {
      ...exampleViewer,
      bedtime: '22_24',
      sleepHabit: 'TALKING',
      cleanLevel: 'WHEN_DIRTY',
      earphoneUsage: 'MOSTLY',
    },
  },
  {
    name: '아침산책',
    face: 'box',
    shown: ['bedtime', 'temperatureSensitivity'],
    answers: {
      ...exampleViewer,
      bedtime: 'BEFORE_22',
      wakeTime: 'BEFORE_07',
      sleepHabit: 'TALKING',
      cleanLevel: 'WHEN_DIRTY',
      phoneBehavior: 'OFTEN',
      relationshipStyle: 'CLOSE',
      temperatureSensitivity: 'COLD',
    },
  },
  {
    name: '느린아침',
    face: 'headphones',
    shown: ['bedtime', 'earphoneUsage'],
    answers: {
      ...exampleViewer,
      bedtime: 'AFTER_02',
      wakeTime: 'AFTER_10',
      sleepHabit: 'SNORING',
      earphoneUsage: 'MOSTLY_SPEAKER',
      screenUsage: 'SCREEN',
      phoneBehavior: 'OFTEN',
      indoorEating: 'MEAL',
      relationshipStyle: 'CLOSE',
      cleanLevel: 'WHEN_DIRTY',
    },
  },
] as const satisfies readonly ExamplePerson[];

const answerLine = ({ shown, answers }: Pick<ExamplePerson, 'shown' | 'answers'>) =>
  shown.map((field) => formatLifestyleOptionLabel(field, answers[field])).join(' · ');

/** The candidates in the order the service lists them: the best fit first. */
export const exampleCandidates = people
  .map((person) => ({
    name: person.name,
    face: person.face,
    line: answerLine(person),
    /** How long the bar is, in percent. */
    fit: perspectiveMatchScore(exampleViewer, person.answers),
  }))
  .sort((a, b) => b.fit - a.fit);

const partner = people[0];

const shownAxes = [
  'BEDTIME',
  'WAKE_TIME',
  'SLEEP_HABIT',
  'SMOKING',
  'RELATIONSHIP',
  'TEMPERATURE',
] as const satisfies readonly PublicProfileCompatibilityAxisId[];

/** The first candidate against the visitor, item by item. */
export const exampleComparison = shownAxes.flatMap((id) => {
  const axis = buildPublicProfileCompatibility(exampleViewer, partner.answers).axes.find(
    (entry) => entry.id === id,
  );
  const pair = comparePairs.find((entry) => entry.axis === id);
  if (!axis || !pair) return [];
  const names = new Set([
    formatLifestyleFieldName(pair.mine),
    formatLifestyleFieldName(pair.theirs),
  ]);
  return [
    {
      id,
      name: [...names].join(' · '),
      mine: axis.comparison.viewerText,
      theirs: axis.comparison.targetText,
      fits: axis.bucket === 'HIGH',
    },
  ];
});

export const examplePartner = { name: partner.name, face: partner.face };

/** The visitor as the other side sees them, on the request they get. */
export const exampleRequester = {
  name: '조용한자정',
  face: 'pajama' as ExampleFace,
  line: answerLine({ shown: ['bedtime', 'temperatureSensitivity'], answers: exampleViewer }),
};

export const exampleScreenCopy = {
  clock: '9:41',
  mine: '나',
  theirs: '상대',
  sameDorm: '같은 기숙사',
  list: { title: '룸메 찾기', order: '생활패턴 적합도가 높은 순' },
  startChat: '대화 시작하기',
  threads: {
    title: '채팅',
    rows: [
      { person: 0, last: '저도 괜찮아요. 알람은요?', time: '방금' },
      { person: 1, last: '청소는 주말에 같이 해요', time: '12분' },
      { person: 2, last: '안녕하세요!', time: '어제' },
    ],
  },
  room: {
    messages: [
      { mine: false, text: '안녕하세요, 불은 보통 몇 시에 끄세요?' },
      { mine: true, text: '자정쯤이요. 늦으면 스탠드만 켜요.' },
      { mine: false, text: '저도 괜찮아요. 알람은요?' },
      { mine: true, text: '진동으로 해 둬요.' },
    ],
    write: '메시지 보내기',
  },
  request: {
    state: '대화 중',
    to: `${partner.name} 님에게`,
    ask: '매칭을 신청할까요?',
    note: '상대가 수락하면 매칭돼요.',
    send: '매칭 신청하기',
    later: '더 대화하기',
  },
  received: {
    title: '받은 신청',
    decline: '거절',
    accept: '수락',
    note: '서로 수락해야 매칭돼요.',
  },
} as const;

/** The people of the thread list, by the place they have among the candidates above. */
export const examplePeople = people.map(({ name, face }) => ({ name, face }));

// Every drawn screen: the caption under it, and what a screen reader reads in its place.
export const exampleScreens = {
  main: {
    label: '예시 화면. 생활패턴 적합도가 높은 순으로 후보가 보이고, 고른 후보와 항목별로 비교해요.',
  },
  list: {
    caption: '후보 목록',
    label: '예시 화면. 후보가 생활패턴 적합도가 높은 순으로 보여요.',
  },
  detail: {
    caption: '후보 상세',
    label: '예시 화면. 나와 상대의 답을 항목별로 비교하고 대화를 시작해요.',
  },
  threads: { caption: '대화 목록', label: '예시 화면. 후보와 나눈 대화가 모여 있어요.' },
  room: { caption: '대화방', label: '예시 화면. 불을 끄는 시간과 알람을 서로 물어봐요.' },
  request: { caption: '내 화면', label: '예시 화면. 대화한 상대에게 매칭을 신청해요.' },
  received: { caption: '상대 화면', label: '예시 화면. 받은 신청을 거절하거나 수락해요.' },
} as const;

export type ExampleScreenId = keyof typeof exampleScreens;
export type ExamplePhoneId = Exclude<ExampleScreenId, 'main'>;
