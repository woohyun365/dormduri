import { lifestyleSchema } from '@repo/profile-contract';
import { describe, expect, it } from 'vitest';
import { dormitories, fullAnswers, lastTermAnswers, noAnswers } from '../__stories__/fixtures';
import { canMustMatch, INTRO_MAX_LENGTH, mustMatchChoices, TOPICS, withAnswers } from './answers';
import { lifestyleAnswers, lifestyleOptions, reviewGroups, shownHabits } from './copy';
import {
  canSkip,
  firstMissing,
  HABIT_QUESTIONS,
  QUESTIONS,
  questionPlace,
  questionsFor,
  WISH_QUESTIONS,
} from './questions';
import {
  openRegistration,
  placeAmongQuestions,
  placeReached,
  registrationReducer,
  startRegistration,
  type RegistrationAction,
  type RegistrationDraft,
  type RegistrationState,
} from './registration';

const ids = dormitories.map(({ id }) => id);
const open = (draft: RegistrationDraft) => openRegistration(draft, ids);
const run = (state: RegistrationState, ...actions: RegistrationAction[]) =>
  actions.reduce(registrationReducer, state);
const at = (place: RegistrationDraft['place'], answers = fullAnswers, answeredBefore = false) =>
  open({ answers, place, answeredBefore, returnTo: null });
/** What is kept of a registration the member leaves. */
const draftOf = ({
  answers,
  place,
  answeredBefore,
  returnTo,
}: RegistrationState): RegistrationDraft => ({ answers, place, answeredBefore, returnTo });

describe('questions', () => {
  it('asks every field of the contract once, each with all of its answers', () => {
    const fields = [...HABIT_QUESTIONS, ...WISH_QUESTIONS];
    expect([...fields].sort()).toEqual(Object.keys(lifestyleAnswers).sort());
    expect(new Set(QUESTIONS).size).toBe(QUESTIONS.length);
    for (const field of fields) {
      for (const { value } of lifestyleOptions(field)) {
        const lifestyle = withAnswers(noAnswers, { lifestyle: { [field]: value } }).lifestyle;
        expect(lifestyle[field], `${field} ${value}`).toBe(value);
      }
    }
  });

  it('lets the wishes, the MBTI and the introduction go without an answer, and nothing else', () => {
    expect(QUESTIONS.filter(canSkip)).toEqual([...WISH_QUESTIONS, 'mbti', 'intro']);
  });

  it('does not ask the sound of one who looks at no screen before sleep, and answers it as the contract asks', () => {
    const answers = withAnswers(fullAnswers, { lifestyle: { screenUsage: 'NONE' } });
    expect(questionsFor(answers)).not.toContain('sleepEnvironment');
    expect(answers.lifestyle.sleepEnvironment).toBe('QUIET');
    expect(lifestyleSchema.safeParse(answers.lifestyle).success).toBe(true);
    expect(firstMissing(answers)).toBeNull();
    const again = withAnswers(answers, { lifestyle: { screenUsage: 'SCREEN' } });
    expect(firstMissing(again)).toBe('sleepEnvironment');
  });
});

describe('what must match', () => {
  it('is offered for an important topic with a wish that leaves someone out', () => {
    expect(mustMatchChoices(fullAnswers)).toEqual(['SMOKING']);
    const stricter = withAnswers(fullAnswers, { lifestyle: { cleanExpectation: 'BASIC' } });
    expect(mustMatchChoices(stricter)).toEqual(['SMOKING', 'CLEAN_LEVEL']);
    const skipped = withAnswers(fullAnswers, { lifestyle: { smokingTolerance: null } });
    expect(mustMatchChoices(skipped)).toEqual([]);
  });

  it('is never offered for drinking, whose answers no one is shown, nor for the bedtime', () => {
    const strict = withAnswers(fullAnswers, { lifestyle: { drinkingTolerance: 'LOW_ONLY' } });
    const offered = TOPICS.filter((topic) => canMustMatch(topic, strict.lifestyle));
    expect(offered).toContain('SMOKING');
    expect(offered).not.toContain('DRINKING');
    expect(offered).not.toContain('BEDTIME');
  });

  it('ends with the wish or the importance it hangs on', () => {
    const anyone = withAnswers(fullAnswers, { lifestyle: { smokingTolerance: 'ANY' } });
    expect(anyone.mustMatchTopics).toEqual([]);
    const other = run(at('importantTopics'), { type: 'toggleImportant', topic: 'SMOKING' });
    expect(other.answers.importantTopics).toEqual(['CLEAN_LEVEL']);
    expect(other.answers.mustMatchTopics).toEqual([]);
  });

  it('takes two important topics and no third', () => {
    const third = run(at('importantTopics'), { type: 'toggleImportant', topic: 'INDOOR_EATING' });
    expect(third.answers.importantTopics).toEqual(['SMOKING', 'CLEAN_LEVEL']);
  });
});

describe('the end of the registration', () => {
  it('shows the same three habits of everyone, and never drinking', () => {
    expect(shownHabits(fullAnswers).map(({ id }) => id)).toEqual([
      'bedtime',
      'cleanLevel',
      'relationshipStyle',
    ]);
  });

  it('opens the answers and comes back to how others see the member', () => {
    const answers = run(at('end'), { type: 'open' });
    const editing = run(answers, { type: 'edit', question: 'dormitory' });
    expect(placeAmongQuestions(editing)).toBeNull();
    expect(run(editing, { type: 'back' })).toMatchObject({ place: 'answers', from: 'back' });
    const changed = run(editing, { type: 'next', change: { dormitoryId: 'saerom' } });
    expect(changed).toMatchObject({ place: 'answers', from: 'back', returnTo: null });
    for (const type of ['next', 'back'] as const) {
      expect(run(changed, { type })).toMatchObject({ place: 'end', from: 'back' });
    }
  });

  it('never leaves the list of every answer with one that is needed and gone', () => {
    const list = run(at('end'), { type: 'open' });
    const emptied = run(
      list,
      { type: 'edit', question: 'importantTopics' },
      { type: 'toggleImportant', topic: 'SMOKING' },
      { type: 'toggleImportant', topic: 'CLEAN_LEVEL' },
      { type: 'back' },
    );
    for (const type of ['next', 'back'] as const) {
      const asked = run(emptied, { type });
      expect(asked).toMatchObject({ place: 'importantTopics', returnTo: 'answers' });
      const again = run(asked, { type: 'toggleImportant', topic: 'SMOKING' }, { type: 'next' });
      expect(again).toMatchObject({ place: 'answers', returnTo: null });
      expect(run(again, { type }).place).toBe('end');
    }
  });

  it('tells no place among the questions while one is asked again at the end', () => {
    expect(placeAmongQuestions(run(at('end'), { type: 'dormitoryGone' }))).toBeNull();
  });

  it('asks for another dormitory when the one picked can no longer be registered', () => {
    const gone = run(at('end'), { type: 'dormitoryGone' });
    expect(gone).toMatchObject({ place: 'dormitory', returnTo: 'end' });
    expect(gone.answers.dormitoryId).toBeNull();
    const again = run(gone, { type: 'next', change: { dormitoryId: 'saerom' } });
    expect(again).toMatchObject({ place: 'end', returnTo: null });
  });
});

describe('registration', () => {
  it('goes through every question to the end and back', () => {
    let state = open(startRegistration(noAnswers));
    const seen: string[] = [];
    while (state.place !== 'end') {
      seen.push(state.place);
      const { place } = state;
      const change =
        place === 'dormitory'
          ? { dormitoryId: 'dasan' }
          : place === 'grade' || place === 'mbti' || place === 'importantTopics'
            ? { [place]: fullAnswers[place] }
            : place === 'intro'
              ? { intro: fullAnswers.intro }
              : { lifestyle: { [place]: fullAnswers.lifestyle[place as 'bedtime'] } };
      state = run(state, { type: 'next', change });
      expect(state.from).toBe('next');
      if (seen.length > QUESTIONS.length) break;
    }
    expect(seen).toEqual([...QUESTIONS]);
    expect(state.answers).toEqual({ ...fullAnswers, mustMatchTopics: [] });
    expect(run(state, { type: 'back' })).toMatchObject({ place: 'intro', from: 'back' });
  });

  it('stays at a question that needs an answer, and passes one that does not without it', () => {
    const waiting = open(startRegistration(noAnswers));
    expect(run(waiting, { type: 'next' })).toEqual(waiting);
    expect(run(at('bedtime'), { type: 'skip' }).place).toBe('bedtime');
    const skipped = run(at('smokingTolerance'), { type: 'skip' });
    expect(skipped.place).toBe('indoorEatingTolerance');
    expect(skipped.answers.lifestyle.smokingTolerance).toBeNull();
  });

  it('opens a draft where it was left', () => {
    const left = { ...noAnswers, dormitoryId: 'dasan', grade: '2' } as const;
    expect(at('bedtime', left)).toMatchObject({ place: 'bedtime', from: null });
  });

  it('asks the dormitory again when it is gone from the list, and goes back to where the member was', () => {
    const draft = {
      answers: fullAnswers,
      place: 'end',
      answeredBefore: false,
      returnTo: null,
    } as const;
    const gone = openRegistration(draft, ['saerom']);
    expect(gone).toMatchObject({ place: 'dormitory', answers: { dormitoryId: null } });
    const again = run(gone, { type: 'next', change: { dormitoryId: 'saerom' } });
    expect(again).toMatchObject({ place: 'end', from: 'next', returnTo: null });
  });

  it('leaves no question out when the dormitory is asked again halfway', () => {
    const half = { ...noAnswers, dormitoryId: 'dasan', grade: '3' } as const;
    const leftAt = (
      place: 'bedtime' | 'phoneTolerance' | 'importantTopics',
      answers = fullAnswers,
    ) => openRegistration({ answers, place, answeredBefore: false, returnTo: null }, ['saerom']);
    const again = { type: 'next', change: { dormitoryId: 'saerom' } } as const;
    const first = run(leftAt('bedtime', half), again);
    expect(first).toMatchObject({ place: 'bedtime', returnTo: null });
    const second = run(first, { type: 'next', change: { lifestyle: { bedtime: '24_02' } } });
    expect(second.place).toBe('wakeTime');
    const undecided = { ...fullAnswers, importantTopics: [], mustMatchTopics: [] };
    for (const place of ['phoneTolerance', 'importantTopics'] as const) {
      expect(run(leftAt(place, undecided), again)).toMatchObject({ place, returnTo: null });
    }
  });

  it('goes back to where the member was when they leave again before the dormitory is picked', () => {
    const gone = openRegistration(
      { answers: fullAnswers, place: 'cleanLevel', answeredBefore: false, returnTo: null },
      ['saerom'],
    );
    const opened = openRegistration(draftOf(gone), ['saerom']);
    expect(placeReached(opened)).toEqual(questionPlace('cleanLevel', fullAnswers));
    const again = run(opened, { type: 'next', change: { dormitoryId: 'saerom' } });
    expect(again).toMatchObject({ place: 'cleanLevel', returnTo: null });
  });

  it('comes back to the list with an answer that was being put right when the member left', () => {
    const undecided = { ...fullAnswers, importantTopics: [], mustMatchTopics: [] };
    const list = at('review', undecided, true);
    expect(list).toMatchObject({ place: 'review', returnTo: null });
    const opened = open(draftOf(run(list, { type: 'edit', question: 'cleanLevel' })));
    expect(opened).toMatchObject({ place: 'cleanLevel', returnTo: 'review' });
    expect(placeReached(opened)).toBeNull();
    expect(run(opened, { type: 'back' }).place).toBe('review');
  });

  it('shows the answers of an earlier term in one list after the dormitory and the grade', () => {
    const state = run(
      open(startRegistration(lastTermAnswers)),
      { type: 'next', change: { dormitoryId: 'dasan' } },
      { type: 'next', change: { grade: '4+' } },
    );
    expect(state.place).toBe('review');
    expect(run(state, { type: 'next' }).place).toBe('end');
    expect(run(state, { type: 'back' }).place).toBe('grade');
  });

  it('comes back to the list with an answer put right there, by way of a question it opens', () => {
    const quiet = withAnswers(fullAnswers, { lifestyle: { screenUsage: 'NONE' } });
    const editing = run(at('review', quiet, true), { type: 'edit', question: 'screenUsage' });
    expect(run(editing, { type: 'back' })).toMatchObject({ place: 'review', from: 'back' });
    const opened = run(editing, { type: 'next', change: { lifestyle: { screenUsage: 'AUDIO' } } });
    expect(opened.place).toBe('sleepEnvironment');
    const done = run(opened, {
      type: 'next',
      change: { lifestyle: { sleepEnvironment: 'EARPHONE' } },
    });
    expect(done).toMatchObject({ place: 'review', from: 'back', returnTo: null });
  });

  it('asks from the list what an earlier term had no answer to', () => {
    const before = { ...fullAnswers, importantTopics: [], mustMatchTopics: [] };
    const list = at('review', before, true);
    expect(run(list, { type: 'next' }).place).toBe('importantTopics');
  });

  it('goes on from what an earlier term had no answer to, without the list again', () => {
    const before = { ...fullAnswers, importantTopics: [], mustMatchTopics: [] };
    const asked = run(at('review', before, true), { type: 'next' });
    expect(placeAmongQuestions(asked)).toBeNull();
    expect(run(asked, { type: 'back' })).toMatchObject({ place: 'review', returnTo: null });
    const left = open(draftOf(asked));
    for (const state of [asked, left]) {
      const answered = run(state, { type: 'toggleImportant', topic: 'SMOKING' }, { type: 'next' });
      expect(answered).toMatchObject({ place: 'end', from: 'next', returnTo: null });
      expect(run(answered, { type: 'back' }).place).toBe('review');
    }
  });

  it('comes back to the row of the answer put right, and asks nothing else before the list is done', () => {
    const before = { ...fullAnswers, importantTopics: [], mustMatchTopics: [] };
    const editing = run(at('review', before, true), { type: 'edit', question: 'cleanLevel' });
    for (const type of ['next', 'back'] as const) {
      expect(run(editing, { type })).toMatchObject({ place: 'review', row: 'cleanLevel' });
    }
    const left = run(editing, { type: 'next' }, { type: 'back' }, { type: 'next' });
    expect(left).toMatchObject({ place: 'review', from: 'next', row: null });
  });

  it('asks for a shorter introduction when one of an earlier term is longer than it can be now', () => {
    const long = { ...fullAnswers, intro: '가'.repeat(INTRO_MAX_LENGTH + 1) };
    const asked = run(at('review', long, true), { type: 'next' });
    expect(asked).toMatchObject({ place: 'intro', returnTo: 'end' });
    expect(run(asked, { type: 'next' }).place).toBe('intro');
    const shorter = { type: 'next', change: { intro: '가'.repeat(INTRO_MAX_LENGTH) } } as const;
    expect(run(asked, shorter).place).toBe('end');
    const skipped = run(asked, { type: 'skip' });
    expect(skipped).toMatchObject({ place: 'end', answers: { intro: '' } });
  });

  it('counts the questions this member gets', () => {
    expect(questionPlace('dormitory', fullAnswers)).toEqual({ at: 1, of: 27 });
    const quiet = withAnswers(fullAnswers, { lifestyle: { screenUsage: 'NONE' } });
    expect(questionPlace('intro', quiet)).toEqual({ at: 26, of: 26 });
  });

  it('counts two questions for one whose habits were answered before, and none for an answer put right', () => {
    const state = open(startRegistration(lastTermAnswers));
    expect(placeAmongQuestions(state)).toEqual({ at: 1, of: 2 });
    const grade = run(state, { type: 'next', change: { dormitoryId: 'dasan' } });
    expect(placeAmongQuestions(grade)).toEqual({ at: 2, of: 2 });
    const list = run(grade, { type: 'next', change: { grade: '3' } });
    expect(placeAmongQuestions(list)).toBeNull();
    const editing = run(list, { type: 'edit', question: 'mbti' });
    expect(placeAmongQuestions(editing)).toBeNull();
  });

  it('lists every answer but the sound that was not asked', () => {
    const quiet = withAnswers(fullAnswers, { lifestyle: { screenUsage: 'NONE' } });
    const names = reviewGroups(quiet).flatMap((group) => group.rows.map((row) => row.id));
    expect(names).toEqual(questionsFor(quiet).slice(2));
  });
});
