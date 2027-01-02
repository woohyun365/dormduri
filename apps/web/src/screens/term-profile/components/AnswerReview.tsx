'use client';

import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import type { TermProfileAnswers } from '../model/answers';
import { registrationCopy, reviewCopy as copy, reviewGroups } from '../model/copy';
import type { QuestionId } from '../model/questions';
import type { ArrivalSide } from '../model/registration';
import { panel } from './looks';
import { StepFoot, StepScreen } from './StepScreen';

// The answers of an earlier term in one list, so that a member who comes back looks them over instead of being asked each
// one again. Pressing one opens its question, and the answer comes back here.
export function AnswerReview({
  answers,
  from,
  onEdit,
  onConfirm,
  onBack,
}: {
  answers: TermProfileAnswers;
  from: ArrivalSide;
  onEdit: (question: QuestionId) => void;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const id = useId();
  const titleRef = useArrivalTitle(from !== null);
  return (
    <StepScreen
      title={copy.title}
      titleRef={titleRef}
      back={{ label: registrationCopy.back, onClick: onBack }}
      from={from}
    >
      <p className="mt-1.5 text-body text-fg-quiet">{copy.note}</p>
      {reviewGroups(answers).map((group, at) => (
        <section key={group.name} aria-labelledby={`${id}-${at}`} className="mt-5.5">
          <h2 id={`${id}-${at}`} className="mb-2 ml-1 text-label font-semibold text-fg-quiet">
            {group.name}
          </h2>
          <ul className={`px-5 py-1.5 ${panel}`}>
            {group.rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => onEdit(row.id)}
                  className="flex min-h-14 w-full scroll-my-16 items-center gap-3 rounded-control py-2 text-left focus-visible:focus-ring"
                >
                  <span className="shrink-0 text-body font-medium">{row.name}</span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-right text-body-sm text-fg-quiet">
                    {row.value}
                  </span>
                  <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-fg-quiet" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <StepFoot>
        <button type="button" onClick={onConfirm} className={tallPrimaryButton}>
          {copy.confirm}
        </button>
      </StepFoot>
    </StepScreen>
  );
}
