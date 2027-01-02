import type { LifestyleData } from '@repo/profile-contract';
import { SHOWN_HABITS, type DormitoryChoice, type TermProfileAnswers, type Topic } from './answers';
import { HABIT_QUESTIONS, WISH_QUESTIONS, type LifestyleField, type QuestionId } from './questions';

// The words of the registration of a term's profile (Owner 2027-01-03). The names and dates of the term and the
// dormitories come from outside. An answer is said here as the member says it; the codes are the contract's.

/** The term a profile is for, as the service names it: '1학기' and '2027년 1학기'. */
export interface TermNames {
  readonly name: string;
  readonly fullName: string;
}

/** A question's words, broken into two lines on a phone. */
export type QuestionWords = readonly [first: string, second: string];

const lifestyleTitles: Record<LifestyleField, QuestionWords> = {
  bedtime: ['보통 몇 시에', '자요?'],
  wakeTime: ['보통 몇 시에', '일어나요?'],
  sleepHabit: ['잠버릇이', '있어요?'],
  noiseSensitivity: ['잘 때 소리에', '잘 깨요?'],
  screenUsage: ['잠들기 전에', '휴대폰을 봐요?'],
  sleepEnvironment: ['잠들 때 소리는', '어떻게 해요?'],
  smokingBehavior: ['담배를', '피워요?'],
  indoorEating: ['방에서', '음식을 먹어요?'],
  phoneBehavior: ['방에서 통화는', '얼마나 해요?'],
  earphoneUsage: ['영상이나 음악은', '어떻게 들어요?'],
  cleanLevel: ['방 정리는', '언제 해요?'],
  drinkingFrequency: ['술은 얼마나', '마셔요?'],
  relationshipStyle: ['룸메이트와는', '어떻게 지내고 싶어요?'],
  temperatureSensitivity: ['더위나 추위를', '타는 편이에요?'],
  smokingTolerance: ['담배를 피우는 건', '어때요?'],
  indoorEatingTolerance: ['방에서 먹는 건', '어때요?'],
  phoneTolerance: ['방에서 통화하는 건', '어때요?'],
  earphoneExpectation: ['영상이나 음악을', '소리 내어 듣는 건 어때요?'],
  cleanExpectation: ['방 정리는', '어땠으면 좋겠어요?'],
  drinkingTolerance: ['술을 마시는 건', '어때요?'],
  sleepEnvPreference: ['잘 때 소리를 트는 건', '어때요?'],
  screenTolerance: ['잘 때 화면을 켜는 건', '어때요?'],
};

export function questionTitle(id: QuestionId, term: TermNames): QuestionWords {
  switch (id) {
    case 'dormitory':
      return [`${term.name}에 살`, '기숙사를 골라 주세요'];
    case 'grade':
      return [`${term.name}에`, '몇 학년이에요?'];
    case 'importantTopics':
      return ['무엇이 가장', '중요해요?'];
    case 'mbti':
      return ['MBTI가', '뭐예요?'];
    case 'intro':
      return ['나를 한두 줄로', '소개해 주세요'];
    default:
      return lifestyleTitles[id];
  }
}

type Labels = { [Field in LifestyleField]: Record<NonNullable<LifestyleData[Field]>, string> };

/** Every answer as the member says it, in the order it is shown. */
export const lifestyleAnswers: Labels = {
  bedtime: {
    BEFORE_22: '22시 이전',
    '22_24': '22~24시',
    '24_02': '24~02시',
    AFTER_02: '02시 이후',
  },
  wakeTime: {
    BEFORE_07: '7시 이전',
    '07_08': '7~8시',
    '08_09': '8~9시',
    '09_10': '9~10시',
    AFTER_10: '10시 이후',
    FLEXIBLE: '수업에 따라 달라요',
  },
  sleepHabit: {
    NONE: '없어요',
    TALKING: '잠꼬대를 해요',
    SNORING: '코를 골아요',
    GRINDING: '이를 갈아요',
  },
  noiseSensitivity: {
    SENSITIVE: '작은 소리에도 깨요',
    NORMAL: '보통이에요',
    DEEP: '잘 안 깨요',
  },
  screenUsage: { NONE: '안 봐요', AUDIO: '음악만 들어요', SCREEN: '화면을 봐요' },
  sleepEnvironment: {
    QUIET: '안 틀어요',
    EARPHONE: '이어폰으로 들어요',
    LOW_SPEAKER: '스피커로 작게 틀어요',
  },
  smokingBehavior: { NO: '안 피워요', E_CIG: '전자담배만 피워요', YES: '피워요' },
  indoorEating: {
    RARELY: '잘 안 먹어요',
    SNACK: '간식은 먹어요',
    MEAL: '배달 음식도 먹어요',
  },
  phoneBehavior: { RARELY: '잘 안 해요', SOMETIMES: '가끔 해요', OFTEN: '자주 해요' },
  earphoneUsage: {
    ALWAYS: '늘 이어폰으로 들어요',
    MOSTLY: '주로 이어폰으로 들어요',
    MOSTLY_SPEAKER: '주로 스피커로 들어요',
    ALWAYS_SPEAKER: '늘 스피커로 들어요',
  },
  cleanLevel: {
    WEEKLY_3_UP: '바로 정리해요',
    WEEKLY_1_2: '눈에 띄면 정리해요',
    WHEN_DIRTY: '몰아서 정리해요',
  },
  drinkingFrequency: {
    NONE: '아예 안 해요',
    RARELY: '거의 안 해요',
    SOMETIMES: '가끔 마셔요',
    OFTEN: '즐기는 편이에요',
  },
  relationshipStyle: { CLOSE: '친하게 지내요', CASUAL: '각자 생활해요' },
  temperatureSensitivity: { COLD: '추위를 타요', NORMAL: '보통이에요', HOT: '더위를 타요' },
  smokingTolerance: {
    NO_ONLY: '안 피우는 사람이 좋아요',
    E_CIG_OK: '전자담배까지는 괜찮아요',
    ANY: '상관없어요',
  },
  indoorEatingTolerance: {
    NO_SMELL: '안 먹었으면 좋겠어요',
    CLEAN_OK: '환기하고 치우면 괜찮아요',
    ANY: '상관없어요',
  },
  phoneTolerance: {
    OUTSIDE_ONLY: '안 했으면 좋겠어요',
    BRIEF_OK: '가끔 짧게는 괜찮아요',
    ANY: '상관없어요',
  },
  earphoneExpectation: {
    MUST: '이어폰으로 들으면 좋겠어요',
    LOW_VOLUME_OK: '작게 틀면 괜찮아요',
    ANY: '상관없어요',
  },
  cleanExpectation: {
    STRICT: '바로 정리하면 좋겠어요',
    BASIC: '눈에 띌 때 정리하면 괜찮아요',
    FLEXIBLE: '몰아서 해도 괜찮아요',
  },
  drinkingTolerance: { LOW_ONLY: '거의 안 마시는 사람이 좋아요', ANY: '상관없어요' },
  sleepEnvPreference: { NO_SPEAKER: '안 틀었으면 좋겠어요', SPEAKER_OK: '작은 소리는 괜찮아요' },
  screenTolerance: {
    NO_SCREEN: '안 켰으면 좋겠어요',
    LOW_OK: '밝기를 낮추면 괜찮아요',
    SCREEN_OK: '상관없어요',
  },
};

export type AnswerOption = { readonly value: string; readonly label: string };

export function lifestyleOptions(field: LifestyleField): readonly AnswerOption[] {
  return Object.entries(lifestyleAnswers[field]).map(([value, label]) => ({ value, label }));
}

/** The name of an answer in a list of them, and on the profile. */
export const answerNames: Record<LifestyleField, string> = {
  bedtime: '취침 시간',
  wakeTime: '기상 시간',
  sleepHabit: '잠버릇',
  noiseSensitivity: '잠귀',
  screenUsage: '잠들 때 화면',
  sleepEnvironment: '잠들 때 소리',
  smokingBehavior: '담배',
  indoorEating: '방에서 먹기',
  phoneBehavior: '방에서 통화',
  earphoneUsage: '영상과 음악',
  cleanLevel: '방 청소',
  drinkingFrequency: '술',
  relationshipStyle: '지내는 방식',
  temperatureSensitivity: '더위와 추위',
  smokingTolerance: '담배',
  indoorEatingTolerance: '방에서 먹기',
  phoneTolerance: '방에서 통화',
  earphoneExpectation: '영상과 음악',
  cleanExpectation: '방 청소',
  drinkingTolerance: '술',
  sleepEnvPreference: '잘 때 소리',
  screenTolerance: '잘 때 화면',
};

export const topicNames: Record<Topic, string> = {
  SMOKING: '담배',
  DRINKING: '술',
  CLEAN_LEVEL: '방 청소',
  INDOOR_EATING: '방에서 먹기',
  PHONE: '통화',
  EARPHONE: '이어폰',
  SLEEP_ENVIRONMENT: '잘 때 소리',
  SCREEN_USAGE: '잘 때 화면',
  BEDTIME: '자는 시간',
};

const mustMatch: Record<Topic, string> = {
  SMOKING: '담배는 꼭 맞아야 해요',
  DRINKING: '술은 꼭 맞아야 해요',
  CLEAN_LEVEL: '방 청소는 꼭 맞아야 해요',
  INDOOR_EATING: '방에서 먹기는 꼭 맞아야 해요',
  PHONE: '통화는 꼭 맞아야 해요',
  EARPHONE: '이어폰은 꼭 맞아야 해요',
  SLEEP_ENVIRONMENT: '잘 때 소리는 꼭 맞아야 해요',
  SCREEN_USAGE: '잘 때 화면은 꼭 맞아야 해요',
  BEDTIME: '자는 시간은 꼭 맞아야 해요',
};

export const gradeNames: Record<NonNullable<TermProfileAnswers['grade']>, string> = {
  '1': '1학년',
  '2': '2학년',
  '3': '3학년',
  '4+': '4학년 이상',
};

export function dormitoryRoom(roomType: number): string {
  return `${roomType}인실`;
}

/** '다산관 2인실' */
export function roomName({ name, roomType }: DormitoryChoice): string {
  return `${name} ${dormitoryRoom(roomType)}`;
}

export const registrationCopy = {
  next: '다음',
  skip: '건너뛰기',
  back: '이전 질문',
  /** Back to a screen that is no question, or from one. */
  backOut: '뒤로',
  leave: '나가기',
  place: (at: number, of: number) => `질문 ${of}개 중 ${at}번째`,
  wishes: '룸메이트에게 바라는 것',
  /** What the dormitory asks for, and what registering fixes. */
  dormitoryNote: (term: TermNames) =>
    `합격한 기숙사를 골라 주세요. 프로필을 만들면 ${term.name} 동안 바꿀 수 없어요.`,
  /** Drinking is shown to no one (PM-R157). */
  drinkingNote: '점수에만 쓰고 다른 사람에게 보이지 않아요.',
  topicsNote: '두 가지까지 고를 수 있어요.',
  topicsFull: '두 가지를 모두 골랐어요. 바꾸려면 고른 것을 먼저 풀어 주세요.',
  mustMatch: (topic: Topic) => mustMatch[topic],
  mustMatchNote: '맞지 않는 사람은 서로 목록에 나오지 않아요.',
  introLabel: '소개',
  introCount: (length: number, most: number) => `${length}/${most}`,
  introCountRead: (length: number, most: number) => `${most}자 가운데 ${length}자를 썼어요`,
  dormitoryGone: {
    title: '그 기숙사는 이제 고를 수 없어요',
    detail: '다른 기숙사를 골라 주세요. 다른 답은 그대로예요.',
  },
  nextNeedsAnswer: '답을 고르면 넘어갈 수 있어요',
  nextNeedsIntro: '소개를 쓰면 넘어갈 수 있어요',
  nextNeedsShorterIntro: (most: number) => `소개를 ${most}자까지 줄이면 넘어갈 수 있어요`,
} as const;

export const resumeCopy = {
  title: ['쓰던 곳부터', '이어서 할까요?'] satisfies QuestionWords,
  place: (at: number, of: number) => `질문 ${of}개 중 ${at}번째까지 왔어요.`,
  resume: '이어서 하기',
  restart: '처음부터 보기',
} as const;

export const reviewCopy = {
  title: ['지난 답', '그대로인가요?'] satisfies QuestionWords,
  note: '달라진 것만 눌러서 고쳐 주세요.',
  habits: '생활 습관',
  wishes: '룸메이트에게 바라는 것',
  rest: '나머지',
  importantTopics: '중요한 것',
  mbti: 'MBTI',
  intro: '소개',
  none: '답하지 않음',
  confirm: '이대로 쓸게요',
} as const;

/** The list of every answer, opened from how others will see the member. */
export const answersCopy = {
  title: '답 고치기',
  place: '기숙사와 학년',
  dormitory: '기숙사',
  grade: '학년',
  confirm: '다 고쳤어요',
} as const;

export const profileCopy = {
  card: (term: TermNames) => `${term.name} 프로필`,
  who: (dormitory: DormitoryChoice | undefined, grade: TermProfileAnswers['grade'], age: number) =>
    [dormitory ? roomName(dormitory) : null, grade ? gradeNames[grade] : null, `${age}세`]
      .filter(Boolean)
      .join('\u00a0· '),
} as const;

const failures = {
  network: {
    title: '연결이 끊겼어요',
    detail: '쓴 답은 그대로예요. 연결을 확인하고 다시 눌러 주세요.',
  },
  failed: {
    title: '지금은 처리하지 못했어요',
    detail: '쓴 답은 그대로예요. 잠시 뒤 다시 눌러 주세요.',
  },
} as const;

/** Drinking is shown to no one (PM-R157). */
export const previewCopy = {
  ...failures,
  title: '이렇게 보여요',
  answers: '답 고치기',
  note: '프로필을 만들어도 아직 나만 볼 수 있어요. 술에 대한 답은 공개해도 보이지 않아요.',
  register: '프로필 만들기',
  ask: (room: string) => `${room}이 맞나요?`,
  askNote: (term: TermNames) => `만들면 ${term.name} 동안 바꿀 수 없어요.`,
  askCancel: '다시 볼게요',
  registering: '프로필을 만들고 있어요',
} as const;

export const registeredCopy = {
  network: { ...failures.network, detail: '연결을 확인하고 다시 눌러 주세요.' },
  failed: { ...failures.failed, detail: '잠시 뒤 다시 눌러 주세요.' },
  title: (term: TermNames) => [`${term.name} 프로필을`, '만들었어요'] satisfies QuestionWords,
  before: (from: string) =>
    [`룸메이트 찾기는 ${from}에 시작해요.`, '그날 바로 공개할까요?'] satisfies QuestionWords,
  open: (room: string) =>
    [
      `공개하면 ${room} 사람들에게 보이고,`,
      '다른 사람의 프로필도 자세히 볼 수 있어요.',
    ] satisfies QuestionWords,
  publishOn: (from: string) => `${from}에 공개하기`,
  publishNow: '지금 공개하기',
  later: '나중에 공개할게요',
  publishing: '공개하고 있어요',
} as const;

/** The habits a profile shows, by name with the member's answers. */
export function shownHabits({ lifestyle }: TermProfileAnswers) {
  return SHOWN_HABITS.map((id) => {
    const labels: Readonly<Record<string, string>> = lifestyleAnswers[id];
    return { id, name: answerNames[id], value: labels[lifestyle[id] ?? ''] ?? reviewCopy.none };
  });
}

export type ReviewGroup = {
  readonly name: string;
  readonly rows: readonly {
    readonly id: QuestionId;
    readonly name: string;
    readonly value: string;
  }[];
};

/** The answers by name, in the groups they are asked in. */
export function reviewGroups(answers: TermProfileAnswers): readonly ReviewGroup[] {
  const row = (id: LifestyleField) => {
    const labels: Readonly<Record<string, string>> = lifestyleAnswers[id];
    const value = answers.lifestyle[id];
    return { id, name: answerNames[id], value: value === null ? reviewCopy.none : labels[value]! };
  };
  return [
    {
      name: reviewCopy.habits,
      rows: HABIT_QUESTIONS.filter(
        (id) => id !== 'sleepEnvironment' || answers.lifestyle.screenUsage !== 'NONE',
      ).map(row),
    },
    { name: reviewCopy.wishes, rows: WISH_QUESTIONS.map(row) },
    {
      name: reviewCopy.rest,
      rows: [
        {
          id: 'importantTopics',
          name: reviewCopy.importantTopics,
          value:
            answers.importantTopics.map((topic) => topicNames[topic]).join(', ') || reviewCopy.none,
        },
        { id: 'mbti', name: reviewCopy.mbti, value: answers.mbti ?? reviewCopy.none },
        { id: 'intro', name: reviewCopy.intro, value: answers.intro.trim() || reviewCopy.none },
      ],
    },
  ];
}

/** Every answer, the dormitory and the grade first. */
export function answerGroups(
  answers: TermProfileAnswers,
  dormitory: DormitoryChoice | undefined,
): readonly ReviewGroup[] {
  return [
    {
      name: answersCopy.place,
      rows: [
        {
          id: 'dormitory',
          name: answersCopy.dormitory,
          value: dormitory ? roomName(dormitory) : reviewCopy.none,
        },
        {
          id: 'grade',
          name: answersCopy.grade,
          value: answers.grade ? gradeNames[answers.grade] : reviewCopy.none,
        },
      ],
    },
    ...reviewGroups(answers),
  ];
}
