'use client';

import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import type { DormitoryChoice, TermProfileAnswers } from '../model/answers';
import { registrationCopy, type TermNames } from '../model/copy';
import { QUESTIONS } from '../model/questions';
import {
  openRegistration,
  placeAmongQuestions,
  placeReached,
  registrationReducer,
  type RegistrationDraft,
} from '../model/registration';
import { AnswerReview } from './AnswerReview';
import { QuestionStep } from './QuestionStep';
import { ResumeStep } from './ResumeStep';
import { TermProfileFrame } from './TermProfileFrame';

// The registration of a term's profile, one question to a screen. What it starts from, where the draft is kept and what
// comes after the last question are the caller's.
export function TermProfileRegistration({
  term,
  dormitories,
  draft,
  resumed = false,
  onDraftChange,
  onLeave,
  end,
  palette,
}: {
  term: TermNames;
  dormitories: readonly DormitoryChoice[];
  /** A new registration (`startRegistration`), or the one the member left. Read once. */
  draft: RegistrationDraft;
  /** The member left this draft halfway and is asked whether to go on. */
  resumed?: boolean;
  /** Told after every change, to keep what the member has answered so far. */
  onDraftChange: (draft: RegistrationDraft) => void;
  /** Back from the first question. */
  onLeave: () => void;
  /** What is drawn past the last question. */
  end: (answers: TermProfileAnswers, onBack: () => void) => ReactNode;
  palette?: AuthPalette;
}) {
  const [state, dispatch] = useReducer(
    registrationReducer,
    dormitories.map(({ id }) => id),
    (ids) => openRegistration(draft, ids),
  );
  const [asksToResume, setAsksToResume] = useState(resumed);
  const { answers, place, answeredBefore, returnTo, from } = state;

  const tell = useRef(onDraftChange);
  useEffect(() => {
    tell.current = onDraftChange;
  });
  const opened = useRef(state);
  useEffect(() => {
    if (opened.current === state) return;
    tell.current({ answers, place, answeredBefore, returnTo });
  }, [state, answers, place, answeredBefore, returnTo]);

  const back = () => {
    if (place === QUESTIONS[0]) onLeave();
    else dispatch({ type: 'back' });
  };

  return (
    <TermProfileFrame palette={palette}>
      {asksToResume ? (
        <ResumeStep
          place={placeReached(state)}
          onResume={() => {
            setAsksToResume(false);
            dispatch({ type: 'arrive' });
          }}
          onRestart={() => {
            setAsksToResume(false);
            dispatch({ type: 'restart' });
          }}
          onLeave={onLeave}
        />
      ) : place === 'end' ? (
        end(answers, back)
      ) : place === 'review' ? (
        <AnswerReview
          answers={answers}
          from={from}
          onEdit={(question) => dispatch({ type: 'edit', question })}
          onConfirm={() => dispatch({ type: 'next' })}
          onBack={back}
        />
      ) : (
        <QuestionStep
          key={place}
          question={place}
          answers={answers}
          term={term}
          dormitories={dormitories}
          place={placeAmongQuestions(state)}
          from={from}
          onChange={(change) => dispatch({ type: 'change', change })}
          onToggleImportant={(topic) => dispatch({ type: 'toggleImportant', topic })}
          onToggleMustMatch={(topic) => dispatch({ type: 'toggleMustMatch', topic })}
          onNext={(change) => dispatch({ type: 'next', change })}
          onSkip={() => dispatch({ type: 'skip' })}
          back={{
            label: place === QUESTIONS[0] ? registrationCopy.leave : registrationCopy.back,
            onClick: back,
          }}
        />
      )}
    </TermProfileFrame>
  );
}
