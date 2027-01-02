'use client';

import {
  PROFILE_GRADE_VALUES,
  PROFILE_MBTI_VALUES,
  type LifestyleData,
  type PublicProfileAdditional,
} from '@repo/profile-contract';
import { useId, useRef, useState, type RefObject } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { ResultNote } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import {
  INTRO_MAX_LENGTH,
  type DormitoryChoice,
  type TermProfileAnswers,
  type Topic,
} from '../model/answers';
import {
  dormitoryRoom,
  gradeNames,
  lifestyleOptions,
  questionTitle,
  registrationCopy as copy,
  type TermNames,
} from '../model/copy';
import {
  canSkip,
  isAnswered,
  isIntroTooLong,
  isLifestyleQuestion,
  isWishQuestion,
  type QuestionId,
} from '../model/questions';
import type { AnswerChange, ArrivalSide } from '../model/registration';
import { AnswerChoices, type AnswerChoice } from './AnswerChoices';
import { ImportantTopics } from './ImportantTopics';
import { panel } from './looks';
import { StepFoot, StepScreen, type StepBack } from './StepScreen';

export type QuestionStepProps = {
  question: QuestionId;
  answers: TermProfileAnswers;
  term: TermNames;
  dormitories: readonly DormitoryChoice[];
  /** How far the member is. Null for one answer put right by itself. */
  place: { readonly at: number; readonly of: number } | null;
  /** The dormitory picked before can no longer be registered, so it is asked again. */
  dormitoryGone?: boolean;
  from: ArrivalSide;
  onChange: (change: AnswerChange) => void;
  onToggleImportant: (topic: Topic) => void;
  onToggleMustMatch: (topic: Topic) => void;
  /** Goes on, with the answer just pressed when there is one. */
  onNext: (change?: AnswerChange) => void;
  onSkip: () => void;
  back: StepBack;
};

// One question. Most are answered by one press, which goes on by itself (Owner 2027-01-02). '다음' comes up where an answer
// stands without having been pressed just now: given before, or picked with the keyboard or a screen reader (Owner
// 2027-01-03). The dormitory, which cannot be changed later, and the questions that are not one press always have it, grey
// until there is an answer. Mount it anew for each question.
export function QuestionStep({
  question,
  answers,
  term,
  dormitories,
  place,
  dormitoryGone = false,
  from,
  onChange,
  onToggleImportant,
  onToggleMustMatch,
  onNext,
  onSkip,
  back,
}: QuestionStepProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const noteId = `${id}-note`;
  const introRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useArrivalTitle(from !== null, question === 'intro' ? introRef : undefined);
  const answerRef = useRef<HTMLInputElement>(null);
  const answered = isAnswered(question, answers);
  const [stood] = useState(answered);
  const [pressed, setPressed] = useState(false);
  const choice = choiceOf(question, answers, dormitories);
  const staysOn = question === 'dormitory' || choice === null;
  const note =
    question === 'dormitory'
      ? copy.dormitoryNote(term)
      : question === 'drinkingFrequency' || question === 'drinkingTolerance'
        ? copy.drinkingNote
        : null;

  return (
    <StepScreen
      title={questionTitle(question, term)}
      titleRef={titleRef}
      titleId={titleId}
      kicker={isWishQuestion(question) ? copy.wishes : undefined}
      place={place ?? undefined}
      back={back}
      onSkip={canSkip(question) ? onSkip : undefined}
      from={from}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (answered) onNext();
          else if (question === 'intro') introRef.current?.focus();
          else answerRef.current?.focus();
        }}
        className="flex flex-1 flex-col"
      >
        {choice ? (
          <AnswerChoices
            labelledBy={titleId}
            describedBy={note ? noteId : undefined}
            options={choice.options}
            value={choice.value}
            onChange={(value) => onChange(choice.change(value))}
            onPressStart={staysOn ? undefined : () => setPressed(true)}
            onPress={staysOn ? undefined : (value) => onNext(choice.change(value))}
            look={question === 'mbti' ? 'tiles' : 'rows'}
            firstRef={answerRef}
          />
        ) : question === 'importantTopics' ? (
          <ImportantTopics
            labelledBy={titleId}
            firstRef={answerRef}
            answers={answers}
            onToggle={onToggleImportant}
            onToggleMustMatch={onToggleMustMatch}
          />
        ) : (
          <IntroBox
            labelledBy={titleId}
            value={answers.intro}
            onChange={(intro) => onChange({ intro })}
            areaRef={introRef}
          />
        )}
        {note ? (
          <p id={noteId} className="mt-3.5 text-body-sm text-fg-quiet">
            {note}
          </p>
        ) : null}
        <StepFoot>
          {question === 'dormitory' && dormitoryGone ? (
            <div className="pb-2">
              <ResultNote
                tone="caution"
                title={copy.dormitoryGone.title}
                detail={copy.dormitoryGone.detail}
              />
            </div>
          ) : null}
          {staysOn || stood || (answered && !pressed) ? (
            <>
              <button
                type="submit"
                aria-disabled={answered ? undefined : 'true'}
                aria-describedby={answered ? undefined : `${id}-needs`}
                className={tallPrimaryButton}
              >
                {copy.next}
              </button>
              {answered ? null : (
                <p id={`${id}-needs`} className="sr-only">
                  {question !== 'intro'
                    ? copy.nextNeedsAnswer
                    : isIntroTooLong(answers)
                      ? copy.nextNeedsShorterIntro(INTRO_MAX_LENGTH)
                      : copy.nextNeedsIntro}
                </p>
              )}
            </>
          ) : null}
        </StepFoot>
      </form>
    </StepScreen>
  );
}

type Choice = {
  readonly options: readonly AnswerChoice[];
  readonly value: string | null;
  readonly change: (value: string) => AnswerChange;
};

/** What a question that one answer of a list settles offers, or null for the other questions. */
function choiceOf(
  question: QuestionId,
  answers: TermProfileAnswers,
  dormitories: readonly DormitoryChoice[],
): Choice | null {
  if (isLifestyleQuestion(question)) {
    return {
      options: lifestyleOptions(question),
      value: answers.lifestyle[question],
      // The options are the contract's codes of this very field.
      change: (value) => ({ lifestyle: { [question]: value } as Partial<LifestyleData> }),
    };
  }
  switch (question) {
    case 'dormitory':
      return {
        options: dormitories.map(({ id, name, roomType }) => ({
          value: id,
          label: name,
          detail: dormitoryRoom(roomType),
        })),
        value: answers.dormitoryId,
        change: (dormitoryId) => ({ dormitoryId }),
      };
    case 'grade':
      return {
        options: PROFILE_GRADE_VALUES.map((value) => ({ value, label: gradeNames[value] })),
        value: answers.grade,
        change: (value) => ({ grade: value as PublicProfileAdditional['grade'] }),
      };
    case 'mbti':
      return {
        options: PROFILE_MBTI_VALUES.map((value) => ({ value, label: value })),
        value: answers.mbti,
        change: (value) => ({ mbti: value as PublicProfileAdditional['mbti'] }),
      };
    default:
      return null;
  }
}

// The box for a line or two about the member. It grows with what is written, and the whole panel puts the cursor in it.
function IntroBox({
  labelledBy,
  value,
  onChange,
  areaRef,
}: {
  labelledBy: string;
  value: string;
  onChange: (value: string) => void;
  areaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const id = useId();
  const most = INTRO_MAX_LENGTH;
  return (
    <label className={`mt-4 flex cursor-text flex-col has-focus-visible:focus-ring ${panel}`}>
      <textarea
        ref={areaRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={most}
        rows={4}
        aria-labelledby={labelledBy}
        aria-describedby={`${id}-count`}
        className="min-h-35.5 w-full resize-none bg-transparent px-5 pt-4.5 text-body-lg text-fg-neutral outline-none grows-with-words"
      />
      <span
        aria-hidden="true"
        className={`px-5 pb-3.5 text-right text-label tabular-nums ${value.trim().length > most ? 'text-fg-danger' : 'text-fg-quiet'}`}
      >
        {copy.introCount(value.length, most)}
      </span>
      <span id={`${id}-count`} className="sr-only">
        {copy.introCountRead(value.length, most)}
      </span>
    </label>
  );
}
