'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import type { DormitoryChoice, TermProfileAnswers } from '../model/answers';
import {
  answerGroups,
  answersCopy,
  registrationCopy,
  reviewCopy,
  reviewGroups,
  roomName,
  type TermNames,
} from '../model/copy';
import { QUESTIONS } from '../model/questions';
import {
  openRegistration,
  placeAmongQuestions,
  placeReached,
  registrationReducer,
  type RegistrationDraft,
} from '../model/registration';
import { AnswerReview } from './AnswerReview';
import { PreviewStep, type RegisterResult } from './PreviewStep';
import type { ProfileMember } from './ProfileCard';
import { QuestionStep } from './QuestionStep';
import { RegisteredStep, type FindingRoommates } from './RegisteredStep';
import { ResumeStep } from './ResumeStep';
import { TermProfileFrame } from './TermProfileFrame';

// The registration of a term's profile, one question to a screen. What it starts from, where the draft is kept, and what
// registers the answers and puts the profile up are the caller's.
export function TermProfileRegistration({
  term,
  dormitories,
  draft,
  resumed = false,
  onDraftChange,
  onLeave,
  member,
  finding,
  onRegister,
  onPublish,
  onLater,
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
  member: ProfileMember;
  /** When others can find the member. */
  finding: FindingRoommates;
  onRegister: (answers: TermProfileAnswers) => Promise<RegisterResult>;
  /** Puts the registered profile up, now or on the day. The caller leaves the screen once it is done. */
  onPublish: () => Promise<'done' | 'failed' | 'network'>;
  /** The member leaves the profile registered and shown to no one. */
  onLater: () => void;
  palette?: AuthPalette;
}) {
  const [state, dispatch] = useReducer(
    registrationReducer,
    dormitories.map(({ id }) => id),
    (ids) => openRegistration(draft, ids),
  );
  const [asksToResume, setAsksToResume] = useState(resumed);
  const { answers, place, answeredBefore, returnTo, from, row } = state;
  /** The dormitory the profile was registered with, '다산관 2인실'. It stands when the list changes afterwards. */
  const [registered, setRegistered] = useState<string | null>(null);
  /** The dormitories that were refused while the caller's list still had them. */
  const [refused, setRefused] = useState<readonly string[]>([]);
  const dormitory = dormitories.find(({ id }) => id === answers.dormitoryId);
  const [dormitoryGone, setDormitoryGone] = useState(
    draft.answers.dormitoryId !== null && answers.dormitoryId === null,
  );
  const askDormitoryAgain = () => {
    setDormitoryGone(true);
    if (answers.dormitoryId) setRefused([...refused, answers.dormitoryId]);
    dispatch({ type: 'dormitoryGone' });
  };
  const register = async () => {
    const result = await onRegister(answers);
    if (result === 'registered' && dormitory) setRegistered(roomName(dormitory));
    if (result === 'dormitoryGone') askDormitoryAgain();
    return result;
  };

  const tell = useRef(onDraftChange);
  useEffect(() => {
    tell.current = onDraftChange;
  });
  const opened = useRef(state);
  useEffect(() => {
    if (opened.current === state) return;
    tell.current({ answers, place, answeredBefore, returnTo });
  }, [state, answers, place, answeredBefore, returnTo]);

  // The first question is left, unless it was opened from the list of answers.
  const leaves = place === QUESTIONS[0] && returnTo !== 'answers';
  const back = () => {
    if (leaves) onLeave();
    else dispatch({ type: 'back' });
  };

  return (
    <TermProfileFrame palette={palette}>
      {registered ? (
        <RegisteredStep
          term={term}
          dormitory={registered}
          finding={finding}
          onPublish={onPublish}
          onLater={onLater}
        />
      ) : asksToResume ? (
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
        <PreviewStep
          term={term}
          member={member}
          dormitory={dormitory}
          answers={answers}
          from={from}
          onOpenAnswers={() => dispatch({ type: 'open' })}
          onRegister={register}
          onDormitoryGone={askDormitoryAgain}
          onBack={back}
        />
      ) : place === 'answers' ? (
        <AnswerReview
          key={place}
          title={answersCopy.title}
          confirm={answersCopy.confirm}
          groups={answerGroups(answers, dormitory)}
          from={from}
          backFrom={row}
          onEdit={(question) => dispatch({ type: 'edit', question })}
          onConfirm={() => dispatch({ type: 'next' })}
          onBack={back}
        />
      ) : place === 'review' ? (
        <AnswerReview
          key={place}
          title={reviewCopy.title}
          note={reviewCopy.note}
          confirm={reviewCopy.confirm}
          groups={reviewGroups(answers)}
          from={from}
          backFrom={row}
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
          dormitories={dormitories.filter(({ id }) => !refused.includes(id))}
          place={placeAmongQuestions(state)}
          dormitoryGone={dormitoryGone}
          from={from}
          onChange={(change) => {
            if (change.dormitoryId) setDormitoryGone(false);
            dispatch({ type: 'change', change });
          }}
          onToggleImportant={(topic) => dispatch({ type: 'toggleImportant', topic })}
          onToggleMustMatch={(topic) => dispatch({ type: 'toggleMustMatch', topic })}
          onNext={(change) => dispatch({ type: 'next', change })}
          onSkip={() => dispatch({ type: 'skip' })}
          back={{
            label: leaves
              ? registrationCopy.leave
              : returnTo === null
                ? registrationCopy.back
                : registrationCopy.backOut,
            onClick: back,
          }}
        />
      )}
    </TermProfileFrame>
  );
}
