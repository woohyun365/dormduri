import { ROOMMATE_CONDITION_FIELDS, type LifestyleData } from '@repo/profile-contract';
import { INTRO_MAX_LENGTH, type TermProfileAnswers } from './answers';

export type LifestyleField = keyof LifestyleData;

/** The member's own habits in the order they are asked. The screen comes before the sound, which may hang on it. */
export const HABIT_QUESTIONS = [
  'bedtime',
  'wakeTime',
  'sleepHabit',
  'noiseSensitivity',
  'screenUsage',
  'sleepEnvironment',
  'smokingBehavior',
  'indoorEating',
  'phoneBehavior',
  'earphoneUsage',
  'cleanLevel',
  'drinkingFrequency',
  'relationshipStyle',
  'temperatureSensitivity',
] as const satisfies readonly LifestyleField[];

export const WISH_QUESTIONS = ROOMMATE_CONDITION_FIELDS;

/** Every question of the registration, one to a screen, in order. */
export const QUESTIONS = [
  'dormitory',
  'grade',
  ...HABIT_QUESTIONS,
  ...WISH_QUESTIONS,
  'importantTopics',
  'mbti',
  'intro',
] as const;
export type QuestionId = (typeof QUESTIONS)[number];

const lifestyleFields: readonly string[] = [...HABIT_QUESTIONS, ...WISH_QUESTIONS];

export function isLifestyleQuestion(id: QuestionId): id is LifestyleField {
  return lifestyleFields.includes(id);
}

export function isWishQuestion(id: QuestionId): id is (typeof WISH_QUESTIONS)[number] {
  return (WISH_QUESTIONS as readonly string[]).includes(id);
}

/** The questions a member may leave without an answer. */
export function canSkip(id: QuestionId): boolean {
  return isWishQuestion(id) || id === 'mbti' || id === 'intro';
}

export function isAnswered(id: QuestionId, answers: TermProfileAnswers): boolean {
  if (isLifestyleQuestion(id)) return answers.lifestyle[id] !== null;
  if (id === 'dormitory') return answers.dormitoryId !== null;
  if (id === 'importantTopics') return answers.importantTopics.length > 0;
  if (id === 'intro') return answers.intro.trim() !== '' && !isIntroTooLong(answers);
  return answers[id] !== null;
}

/** The questions this member gets: the sound before sleep is not asked of one who looks at no screen then. */
export function questionsFor(answers: TermProfileAnswers): readonly QuestionId[] {
  return answers.lifestyle.screenUsage === 'NONE'
    ? QUESTIONS.filter((id) => id !== 'sleepEnvironment')
    : QUESTIONS;
}

/** The question `by` places on, or null past either end. */
export function questionBeside(
  id: QuestionId,
  by: 1 | -1,
  answers: TermProfileAnswers,
): QuestionId | null {
  const all = questionsFor(answers);
  return all[all.indexOf(id) + by] ?? null;
}

/** An intro of an earlier term may be longer than one is now. */
export function isIntroTooLong({ intro }: TermProfileAnswers): boolean {
  return intro.trim().length > INTRO_MAX_LENGTH;
}

/** Whether the question keeps the member from going on: it needs an answer and has none, or its answer does not do. */
export function holdsBack(id: QuestionId, answers: TermProfileAnswers): boolean {
  if (id === 'intro') return isIntroTooLong(answers);
  return !canSkip(id) && !isAnswered(id, answers);
}

/** The first question that keeps the member from going on. */
export function firstMissing(answers: TermProfileAnswers): QuestionId | null {
  return questionsFor(answers).find((id) => holdsBack(id, answers)) ?? null;
}

/** Where a question stands among the member's own, the first one 1. */
export function questionPlace(
  id: QuestionId,
  answers: TermProfileAnswers,
): { readonly at: number; readonly of: number } {
  const all = questionsFor(answers);
  return { at: all.indexOf(id) + 1, of: all.length };
}
