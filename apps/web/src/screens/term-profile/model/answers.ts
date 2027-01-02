import type {
  LifestyleData,
  PublicProfileAdditional,
  PublicProfileCompatibilityAxisId,
} from '@repo/profile-contract';

/**
 * What a member can call important: what the score compares, by the contract's own names. Drinking is scored and shown to no
 * one (PM-R157), so the contract has no name for it yet.
 */
export const TOPICS = [
  'SMOKING',
  'DRINKING',
  'CLEAN_LEVEL',
  'INDOOR_EATING',
  'PHONE',
  'EARPHONE',
  'SLEEP_ENVIRONMENT',
  'SCREEN_USAGE',
  'BEDTIME',
] as const satisfies readonly (PublicProfileCompatibilityAxisId | 'DRINKING')[];
export type Topic = (typeof TOPICS)[number];

export const MAX_IMPORTANT_TOPICS = 2;

/** Four lines on a phone (Owner 2027-01-03). The contract of today's service takes more, and stays as it is. */
export const INTRO_MAX_LENGTH = 100;

/** What a profile shows of the habits, the same three of everyone (Owner 2027-01-03). */
export const SHOWN_HABITS = [
  'bedtime',
  'cleanLevel',
  'relationshipStyle',
] as const satisfies readonly (keyof LifestyleData)[];

/** A dormitory the member can register. */
export type DormitoryChoice = {
  readonly id: string;
  readonly name: string;
  readonly roomType: number;
};

/** What the member answers to register the profile of a term. Null, '' and [] are questions with no answer. */
export interface TermProfileAnswers {
  readonly dormitoryId: string | null;
  readonly grade: PublicProfileAdditional['grade'];
  readonly lifestyle: LifestyleData;
  readonly importantTopics: readonly Topic[];
  readonly mustMatchTopics: readonly Topic[];
  readonly mbti: PublicProfileAdditional['mbti'];
  readonly intro: string;
}

export const NO_ANSWERS: TermProfileAnswers = {
  dormitoryId: null,
  grade: null,
  lifestyle: {
    bedtime: null,
    wakeTime: null,
    sleepHabit: null,
    sleepEnvironment: null,
    screenUsage: null,
    noiseSensitivity: null,
    smokingBehavior: null,
    indoorEating: null,
    phoneBehavior: null,
    earphoneUsage: null,
    cleanLevel: null,
    drinkingFrequency: null,
    relationshipStyle: null,
    temperatureSensitivity: null,
    smokingTolerance: null,
    phoneTolerance: null,
    earphoneExpectation: null,
    sleepEnvPreference: null,
    screenTolerance: null,
    indoorEatingTolerance: null,
    cleanExpectation: null,
    drinkingTolerance: null,
  },
  importantTopics: [],
  mustMatchTopics: [],
  mbti: null,
  intro: '',
};

/**
 * What the member wishes of a roommate on a topic, with the answer that leaves no one out. Drinking has none here: its
 * answers are shown to no one (PM-R157), so nothing a member sees may depend on them. Neither has the bedtime, which no
 * wish is asked of.
 */
const wishes: Partial<Record<Topic, { field: keyof LifestyleData; anyone: string }>> = {
  SMOKING: { field: 'smokingTolerance', anyone: 'ANY' },
  CLEAN_LEVEL: { field: 'cleanExpectation', anyone: 'FLEXIBLE' },
  INDOOR_EATING: { field: 'indoorEatingTolerance', anyone: 'ANY' },
  PHONE: { field: 'phoneTolerance', anyone: 'ANY' },
  EARPHONE: { field: 'earphoneExpectation', anyone: 'ANY' },
  SLEEP_ENVIRONMENT: { field: 'sleepEnvPreference', anyone: 'SPEAKER_OK' },
  SCREEN_USAGE: { field: 'screenTolerance', anyone: 'SCREEN_OK' },
};

/** Whether the member wishes something on the topic that a roommate may not meet. */
export function canMustMatch(topic: Topic, lifestyle: LifestyleData): boolean {
  const wish = wishes[topic];
  if (!wish) return false;
  const answer = lifestyle[wish.field];
  return answer !== null && answer !== wish.anyone;
}

/** The important topics that can also be told to match, in the order they were picked. */
export function mustMatchChoices(answers: TermProfileAnswers): readonly Topic[] {
  return answers.importantTopics.filter((topic) => canMustMatch(topic, answers.lifestyle));
}

/**
 * The answers with some of them changed, and what hangs on those put right: one who looks at no screen before sleep has no
 * sound on either (the contract's rule), and a topic must match only while it is important and a wish stands.
 */
export function withAnswers(
  answers: TermProfileAnswers,
  change: Partial<Omit<TermProfileAnswers, 'lifestyle'>> & { lifestyle?: Partial<LifestyleData> },
): TermProfileAnswers {
  const lifestyle = { ...answers.lifestyle, ...change.lifestyle };
  if (lifestyle.screenUsage === 'NONE') lifestyle.sleepEnvironment = 'QUIET';
  else if (answers.lifestyle.screenUsage === 'NONE' && !change.lifestyle?.sleepEnvironment) {
    // The sound was never asked of this member.
    lifestyle.sleepEnvironment = null;
  }
  const next = { ...answers, ...change, lifestyle };
  const choices = mustMatchChoices(next);
  return { ...next, mustMatchTopics: next.mustMatchTopics.filter((it) => choices.includes(it)) };
}

/** Picks the topic or takes it back. A third one is not picked. */
export function toggleImportant(answers: TermProfileAnswers, topic: Topic): TermProfileAnswers {
  const picked = answers.importantTopics;
  if (picked.includes(topic)) {
    return withAnswers(answers, { importantTopics: picked.filter((it) => it !== topic) });
  }
  if (picked.length >= MAX_IMPORTANT_TOPICS) return answers;
  return withAnswers(answers, { importantTopics: [...picked, topic] });
}

export function toggleMustMatch(answers: TermProfileAnswers, topic: Topic): TermProfileAnswers {
  const on = answers.mustMatchTopics;
  return withAnswers(answers, {
    mustMatchTopics: on.includes(topic) ? on.filter((it) => it !== topic) : [...on, topic],
  });
}
