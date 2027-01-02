'use client';

import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { registrationCopy, type QuestionWords, type ReviewGroup } from '../model/copy';
import type { QuestionId } from '../model/questions';
import type { ArrivalSide } from '../model/registration';
import { panel } from './looks';
import { StepFoot, StepScreen } from './StepScreen';

// Answers in one list: those of an earlier term, which a member who comes back looks over instead of being asked each one
// again, or all of them before they are registered. Pressing one opens its question, and the answer comes back to its row.
export function AnswerReview({
  title,
  note,
  confirm,
  groups,
  from,
  backFrom,
  onEdit,
  onConfirm,
  onBack,
}: {
  title: QuestionWords | string;
  note?: string;
  confirm: string;
  groups: readonly ReviewGroup[];
  from: ArrivalSide;
  /** The question the member comes back from: the list stands at its row, with the focus on it. */
  backFrom: QuestionId | null;
  onEdit: (question: QuestionId) => void;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const id = useId();
  // The dormitory may be asked again on the way to a list that does not have it.
  const hasRow = groups.some((group) => group.rows.some((row) => row.id === backFrom));
  const titleRef = useArrivalTitle(from !== null && !hasRow);
  const rowRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    rowRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
    rowRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <StepScreen
      title={title}
      titleRef={titleRef}
      back={{ label: registrationCopy.backOut, onClick: onBack }}
      from={from}
    >
      {note ? <p className="mt-1.5 text-body text-fg-quiet">{note}</p> : null}
      {groups.map((group, at) => (
        <section key={group.name} aria-labelledby={`${id}-${at}`} className="mt-5.5">
          <h2 id={`${id}-${at}`} className="mb-2 ml-1 text-label font-semibold text-fg-quiet">
            {group.name}
          </h2>
          <ul className={`px-5 py-1.5 ${panel}`}>
            {group.rows.map((row) => (
              <li key={row.id}>
                <button
                  ref={row.id === backFrom ? rowRef : undefined}
                  type="button"
                  onClick={() => onEdit(row.id)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-control py-2 text-left focus-visible:focus-ring"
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
          {confirm}
        </button>
      </StepFoot>
    </StepScreen>
  );
}
