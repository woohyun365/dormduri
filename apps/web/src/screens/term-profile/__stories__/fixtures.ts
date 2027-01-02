import { NO_ANSWERS, type DormitoryChoice, type TermProfileAnswers } from '../model/answers';
import type { TermNames } from '../model/copy';

// What the stories and tests of a term's profile show. Invented, but for the names of the dormitories.
export const term: TermNames = { name: '1학기', fullName: '2027년 1학기' };

export const dormitories: readonly DormitoryChoice[] = [
  { id: 'dasan', name: '다산관', roomType: 2 },
  { id: 'saerom', name: '새롬관', roomType: 2 },
  { id: 'irum', name: '이룸관', roomType: 2 },
  { id: 'toegye', name: '퇴계관', roomType: 2 },
];

/** Every question answered. */
export const fullAnswers: TermProfileAnswers = {
  dormitoryId: 'dasan',
  grade: '3',
  lifestyle: {
    bedtime: '24_02',
    wakeTime: '08_09',
    sleepHabit: 'NONE',
    noiseSensitivity: 'NORMAL',
    screenUsage: 'SCREEN',
    sleepEnvironment: 'EARPHONE',
    smokingBehavior: 'NO',
    indoorEating: 'SNACK',
    phoneBehavior: 'SOMETIMES',
    earphoneUsage: 'MOSTLY',
    cleanLevel: 'WEEKLY_1_2',
    drinkingFrequency: 'RARELY',
    relationshipStyle: 'CLOSE',
    temperatureSensitivity: 'HOT',
    smokingTolerance: 'NO_ONLY',
    indoorEatingTolerance: 'ANY',
    phoneTolerance: 'BRIEF_OK',
    earphoneExpectation: 'MUST',
    cleanExpectation: 'FLEXIBLE',
    drinkingTolerance: 'ANY',
    sleepEnvPreference: 'NO_SPEAKER',
    screenTolerance: 'LOW_OK',
  },
  importantTopics: ['SMOKING', 'CLEAN_LEVEL'],
  mustMatchTopics: ['SMOKING'],
  mbti: 'ISFJ',
  intro: '개강 전에 미리 만나 이야기해 보고 싶어요. 방은 늘 깨끗하게 쓰는 편이에요.',
};

/** What an earlier term leaves: the dormitory is asked again, and the grade may have changed. */
export const lastTermAnswers: TermProfileAnswers = {
  ...fullAnswers,
  dormitoryId: null,
  grade: null,
};

export const noAnswers = NO_ANSWERS;
