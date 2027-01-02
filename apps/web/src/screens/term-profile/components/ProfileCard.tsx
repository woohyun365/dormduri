import { BearFace } from '@/screens/ui/bear';
import type { BearName } from '@/screens/ui/model/bears';
import type { DormitoryChoice, TermProfileAnswers } from '../model/answers';
import { profileCopy as copy, shownHabits, type TermNames } from '../model/copy';
import { panel } from './looks';

/** What a profile shows of the member that the registration does not ask. */
export type ProfileMember = {
  readonly nickname: string;
  readonly age: number;
  readonly bear: BearName;
};

// The profile as others see it: who the member is, what they wrote and three of their habits, the same of everyone.
// Drinking is not among them (PM-R157).
export function ProfileCard({
  term,
  member,
  dormitory,
  answers,
}: {
  term: TermNames;
  member: ProfileMember;
  dormitory: DormitoryChoice | undefined;
  answers: TermProfileAnswers;
}) {
  const intro = answers.intro.trim();
  return (
    <section aria-label={copy.card(term)} className={`p-5 ${panel}`}>
      <p className="text-body-sm font-semibold text-fg-brand">{term.fullName}</p>
      <div className="mt-3 flex items-center gap-3.5">
        <BearFace bear={member.bear} className="size-15 shrink-0" />
        <div className="min-w-0 wrap-anywhere">
          <p className="text-choice font-semibold">{member.nickname}</p>
          <p className="text-body-sm text-fg-quiet">
            {copy.who(dormitory, answers.grade, member.age)}
          </p>
        </div>
      </div>
      {intro ? <p className="mt-3.5 text-body wrap-anywhere whitespace-pre-line">{intro}</p> : null}
      <dl className="mt-3">
        {shownHabits(answers).map((row) => (
          <div key={row.id} className="flex min-h-8.5 items-center gap-4 py-1">
            <dt className="w-21 shrink-0 text-body-sm text-fg-quiet">{row.name}</dt>
            <dd className="min-w-0 text-chip font-semibold">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
