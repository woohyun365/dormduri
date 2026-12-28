import type { LifestyleData } from '@repo/profile-contract';
import { exampleViewer } from './demoData';

// The five habits a visitor tries on the room picture (RoomSection), said the way the two would say
// them (Owner 2026-12-29). 나 is the page's one example visitor; the other person's answers are invented
// so that every habit differs or meets in a way the picture can show. A sentence belongs to a survey
// answer: when exampleViewer answers otherwise, this no longer compiles until that answer has one.

export type RoomHabitId = 'bedtime' | 'wakeTime' | 'sound' | 'screen' | 'temperature';

type Says<Field extends keyof LifestyleData> = Partial<
  Record<NonNullable<LifestyleData[Field]>, string>
>;

const bedtime = {
  '24_02': '보통 24~02시에 자요.',
  AFTER_02: '보통 02시 이후에 자요.',
} as const satisfies Says<'bedtime'>;
const wakeTime = {
  '08_09': '보통 8~9시에 일어나요.',
  AFTER_10: '보통 10시 이후에 일어나요.',
} as const satisfies Says<'wakeTime'>;
const earphoneExpectation = {
  MUST: '소리는 이어폰으로 들으면 좋겠어요.',
} as const satisfies Says<'earphoneExpectation'>;
const earphoneUsage = { ALWAYS: '항상 이어폰을 껴요.' } as const satisfies Says<'earphoneUsage'>;
const screenTolerance = {
  LOW_OK: '화면은 밝기만 낮추면 괜찮아요.',
} as const satisfies Says<'screenTolerance'>;
const screenUsage = { SCREEN: '화면을 보다가 자요.' } as const satisfies Says<'screenUsage'>;
const temperature = {
  HOT: '더위를 타는 편이에요.',
  COLD: '추위를 타는 편이에요.',
} as const satisfies Says<'temperatureSensitivity'>;

interface RoomHabit {
  readonly id: RoomHabitId;
  readonly label: string;
  readonly mine: string;
  readonly theirs: string;
}

export const roomHabits: readonly RoomHabit[] = [
  {
    id: 'bedtime',
    label: '취침 시간',
    mine: bedtime[exampleViewer.bedtime],
    theirs: bedtime.AFTER_02,
  },
  {
    id: 'wakeTime',
    label: '기상 시간',
    mine: wakeTime[exampleViewer.wakeTime],
    theirs: wakeTime.AFTER_10,
  },
  {
    id: 'sound',
    label: '이어폰 사용',
    mine: earphoneExpectation[exampleViewer.earphoneExpectation],
    theirs: earphoneUsage.ALWAYS,
  },
  {
    id: 'screen',
    label: '잠들 때 화면',
    mine: screenTolerance[exampleViewer.screenTolerance],
    theirs: screenUsage.SCREEN,
  },
  {
    id: 'temperature',
    label: '온도 민감도',
    mine: temperature[exampleViewer.temperatureSensitivity],
    theirs: temperature.COLD,
  },
];
