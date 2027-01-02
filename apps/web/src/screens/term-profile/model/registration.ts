import {
  toggleImportant,
  toggleMustMatch,
  withAnswers,
  type TermProfileAnswers,
  type Topic,
} from './answers';
import {
  canSkip,
  firstMissing,
  holdsBack,
  HABIT_QUESTIONS,
  isAnswered,
  questionBeside,
  questionPlace,
  questionsFor,
  type QuestionId,
} from './questions';

/**
 * Where the member is: at a question, at the list of the answers given before (`review`), past the last question, where they
 * see how others will see them (`end`), or at the list of every answer opened from there (`answers`).
 */
export type RegistrationPlace = QuestionId | 'review' | 'end' | 'answers';

const isList = (place: RegistrationPlace | null) => place === 'review' || place === 'answers';
const isHabit = (id: QuestionId) => (HABIT_QUESTIONS as readonly QuestionId[]).includes(id);
const isQuestion = (place: RegistrationPlace): place is QuestionId =>
  !isList(place) && place !== 'end';

/** The side a screen comes in from. Null for the one a page opens on, which stands still and takes no focus. */
export type ArrivalSide = 'next' | 'back' | null;

/** What is kept of a registration that is not finished, for the member to go on with later. */
export interface RegistrationDraft {
  readonly answers: TermProfileAnswers;
  readonly place: RegistrationPlace;
  /** The habits were answered in an earlier term, so they are looked over in one list and not asked again. */
  readonly answeredBefore: boolean;
  /**
   * Where the member goes back to from a question out of its turn: the list, for an answer put right there, or the place
   * they had come to when a question before it had to be asked again. Null where the questions come in order.
   */
  readonly returnTo: RegistrationPlace | null;
}

export interface RegistrationState extends RegistrationDraft {
  readonly from: ArrivalSide;
  /** In a list, the answer the member comes back from: the list opens on its row. */
  readonly row: QuestionId | null;
}

/**
 * How far the member is among the questions asked one by one. One whose habits were answered before is asked the dormitory
 * and the grade alone. Null at a screen that is no question, at an answer put right from the list, and at one that is
 * asked after all the others.
 */
export function placeAmongQuestions(
  state: RegistrationState,
): { readonly at: number; readonly of: number } | null {
  const { place, answers, answeredBefore, returnTo } = state;
  if (!isQuestion(place) || isList(returnTo) || returnTo === 'end') return null;
  const { at, of } = questionPlace(place, answers);
  return answeredBefore ? { at: Math.min(at, 2), of: 2 } : { at, of };
}

/** How far the member had come, also while a question before that place is asked again. */
export function placeReached(state: RegistrationState): ReturnType<typeof placeAmongQuestions> {
  return placeAmongQuestions({ ...state, place: state.returnTo ?? state.place, returnTo: null });
}

export type AnswerChange = Parameters<typeof withAnswers>[1];

export type RegistrationAction =
  | { readonly type: 'change'; readonly change: AnswerChange }
  | { readonly type: 'toggleImportant'; readonly topic: Topic }
  | { readonly type: 'toggleMustMatch'; readonly topic: Topic }
  /** Goes on, with the answer just pressed when there is one. */
  | { readonly type: 'next'; readonly change?: AnswerChange }
  | { readonly type: 'skip' }
  | { readonly type: 'back' }
  | { readonly type: 'edit'; readonly question: QuestionId }
  /** Opens the list of every answer. */
  | { readonly type: 'open' }
  /** The dormitory could not be registered any more, so another one is asked for. */
  | { readonly type: 'dormitoryGone' }
  | { readonly type: 'restart' }
  /** The member goes on from where the draft was opened, and the screen there takes the focus. */
  | { readonly type: 'arrive' };

/** A new registration. Answers of an earlier term come without its dormitory, which every term asks again. */
export function startRegistration(answers: TermProfileAnswers): RegistrationDraft {
  return {
    answers,
    place: 'dormitory',
    answeredBefore: HABIT_QUESTIONS.every((id) => answers.lifestyle[id] !== null),
    returnTo: null,
  };
}

/** The first question before a place that needs an answer and has none. The list comes after the dormitory and the grade. */
function missingBefore(answers: TermProfileAnswers, place: RegistrationPlace): QuestionId | null {
  const all = questionsFor(answers);
  const next = place === 'review' ? HABIT_QUESTIONS[0] : place;
  const before = isQuestion(next) ? all.slice(0, all.indexOf(next)) : all;
  return before.find((id) => holdsBack(id, answers)) ?? null;
}

/** The habit an answer has opened, as the sound before sleep. */
const missingHabit = (answers: TermProfileAnswers) =>
  questionsFor(answers).find((id) => isHabit(id) && !isAnswered(id, answers)) ?? null;

/**
 * Opens a draft where the member left it. A question before that place that needs an answer and has none comes first, as
 * when the dormitory is gone from the list, and the member goes back to the place from there.
 */
export function openRegistration(
  draft: RegistrationDraft,
  dormitoryIds: readonly string[],
): RegistrationState {
  const { dormitoryId } = draft.answers;
  const gone = dormitoryId !== null && !dormitoryIds.includes(dormitoryId);
  const answers = gone ? { ...draft.answers, dormitoryId: null } : draft.answers;
  const missing = missingBefore(answers, draft.place);
  return {
    ...draft,
    answers,
    place: missing ?? draft.place,
    from: null,
    row: null,
    returnTo: draft.returnTo ?? (missing ? draft.place : null),
  };
}

export function registrationReducer(
  state: RegistrationState,
  action: RegistrationAction,
): RegistrationState {
  const next = step(state, action);
  if (next.place === state.place) return next;
  const comesBack = isList(next.place) && isQuestion(state.place) && next.from === 'back';
  return { ...next, row: comesBack ? state.place : null };
}

function step(state: RegistrationState, action: RegistrationAction): RegistrationState {
  switch (action.type) {
    case 'change':
      return { ...state, answers: withAnswers(state.answers, action.change) };
    case 'toggleImportant':
      return { ...state, answers: toggleImportant(state.answers, action.topic) };
    case 'toggleMustMatch':
      return { ...state, answers: toggleMustMatch(state.answers, action.topic) };
    case 'next': {
      const answers = action.change ? withAnswers(state.answers, action.change) : state.answers;
      return goOn({ ...state, answers });
    }
    case 'skip':
      return skip(state);
    case 'back':
      return goBack(state);
    case 'edit':
      return {
        ...state,
        place: action.question,
        from: 'next',
        returnTo: state.place === 'answers' ? 'answers' : 'review',
      };
    case 'open':
      return { ...state, place: 'answers', from: 'next' };
    case 'dormitoryGone':
      return {
        ...state,
        answers: withAnswers(state.answers, { dormitoryId: null }),
        place: 'dormitory',
        from: 'back',
        returnTo: 'end',
      };
    case 'arrive':
      return { ...state, from: 'next' };
    case 'restart':
      return { ...state, place: 'dormitory', from: 'next', returnTo: null };
  }
}

/**
 * Out of the list of every answer, by its button or the arrow. An answer that was taken back there and is needed is asked
 * first, so that the end never has less than can be registered.
 */
function leaveAnswers(state: RegistrationState): RegistrationState {
  const missing = firstMissing(state.answers);
  return missing
    ? { ...state, place: missing, from: 'next', returnTo: 'answers' }
    : { ...state, place: 'end', from: 'back' };
}

function goOn(state: RegistrationState): RegistrationState {
  const { place, answers } = state;
  if (place === 'end') return state;
  if (place === 'answers') return leaveAnswers(state);
  if (place === 'review') {
    // What an earlier term had no answer to is asked once the list is looked over, and leads on from there.
    const missing = firstMissing(answers);
    return missing
      ? { ...state, place: missing, from: 'next', returnTo: 'end' }
      : { ...state, place: 'end', from: 'next' };
  }
  if (holdsBack(place, answers)) return state;
  if (state.returnTo !== null) {
    // A new answer may open a question that was not asked before. What comes after the place is asked in its turn.
    const missing = isList(state.returnTo)
      ? missingHabit(answers)
      : missingBefore(answers, state.returnTo);
    return missing
      ? { ...state, place: missing, from: 'next' }
      : {
          ...state,
          place: state.returnTo,
          from: isList(state.returnTo) ? 'back' : 'next',
          returnTo: null,
        };
  }
  if (state.answeredBefore && place === 'grade') return { ...state, place: 'review', from: 'next' };
  return { ...state, place: questionBeside(place, 1, answers) ?? 'end', from: 'next' };
}

function skip(state: RegistrationState): RegistrationState {
  const { place } = state;
  if (!isQuestion(place) || !canSkip(place)) return state;
  const none: AnswerChange =
    place === 'intro'
      ? { intro: '' }
      : place === 'mbti'
        ? { mbti: null }
        : { lifestyle: { [place]: null } };
  return goOn({ ...state, answers: withAnswers(state.answers, none) });
}

function goBack(state: RegistrationState): RegistrationState {
  const { place, answers } = state;
  if (place === 'end') {
    return { ...state, place: state.answeredBefore ? 'review' : 'intro', from: 'back' };
  }
  if (place === 'answers') return leaveAnswers(state);
  if (place === 'review') return { ...state, place: 'grade', from: 'back' };
  if (state.returnTo !== null && isList(state.returnTo)) {
    return { ...state, place: state.returnTo, from: 'back', returnTo: null };
  }
  // One whose habits were answered before comes to a question after the grade by way of the list alone.
  if (state.answeredBefore && place !== 'dormitory' && place !== 'grade') {
    return { ...state, place: 'review', from: 'back', returnTo: null };
  }
  const before = questionBeside(place, -1, answers);
  return before ? { ...state, place: before, from: 'back' } : state;
}
