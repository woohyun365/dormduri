'use client';

import { useState } from 'react';
import type {
  MemberFeedbackNotesResponse,
  MemberFeedbackPeriod,
  MemberFeedbackResponse,
} from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { SelectField } from '@/ui/fields';
import { TableRegion, TD, TH } from '@/ui/table';
import { FeedbackNotes } from './FeedbackNotes';
import { choiceLabel, NOT_CHOSEN, periodLabel, questionLabels } from './member-feedback-labels';

type Question = MemberFeedbackResponse['surveys'][number];

const NUMBER = `${TD} text-right whitespace-nowrap tabular-nums`;
const count = (value: number) => `${value.toLocaleString('ko-KR')}건`;

const countOf = ({ choices }: MemberFeedbackPeriod, choice: string) =>
  choices.find((entry) => entry.choice === choice)?.count ?? null;

/** What a period says of a choice it does not list: too few to show, or nobody picked it. */
const cell = (period: MemberFeedbackPeriod, choice: string) => {
  const shown = countOf(period, choice);
  if (shown !== null) return count(shown);
  return period.smallChoicesTotal === null ? count(0) : '합계에 포함';
};

/** The choices of both periods, the most picked one of the shown period first and 고르지 않음 last. */
function choicesOf(period: MemberFeedbackPeriod, before: MemberFeedbackPeriod | undefined) {
  const names = new Set(
    [...period.choices, ...(before?.choices ?? [])].map(({ choice }) => choice),
  );
  return [...names].sort(
    (a, b) =>
      Number(a === NOT_CHOSEN) - Number(b === NOT_CHOSEN) ||
      (countOf(period, b) ?? 0) - (countOf(period, a) ?? 0),
  );
}

/** An SVG width, because the page's content security policy refuses an inline style. */
function Bar({ value, most }: { readonly value: number; readonly most: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 1"
      preserveAspectRatio="none"
      className="block h-3 w-full"
    >
      <rect width={(value / most) * 100} height="1" className="fill-chart-member" />
    </svg>
  );
}

/**
 * One question: how the answers of an ended period are spread, beside the period before it, and what members wrote in that
 * period. `notes` is null for an operator who may not read them.
 */
export function FeedbackQuestion({
  question,
  notes,
}: {
  readonly question: Question;
  readonly notes: MemberFeedbackNotesResponse['periods'] | null;
}) {
  const { title, column, notes: notesTitle } = questionLabels(question);
  const id = `feedback-${question.survey}-${question.question}`.toLowerCase();
  const [chosen, setChosen] = useState(0);
  const { periods } = question;
  const period = periods[chosen];
  if (!period) {
    return (
      <Card id={id} title={title}>
        <p className="text-body text-fg-description">모으는 중입니다.</p>
      </Card>
    );
  }
  const before = periods[chosen + 1];
  const small = [period.smallChoicesTotal, before?.smallChoicesTotal ?? null];
  const most = Math.max(
    period.smallChoicesTotal ?? 0,
    ...period.choices.map((choice) => choice.count),
  );
  const choices = choicesOf(period, before);
  const row = (key: string, name: string, value: number | null, now: string, then: string) => (
    <tr key={key}>
      <th scope="row" className={`${TD} text-left font-normal`}>
        {name}
      </th>
      <td className={`${TD} max-sm:hidden`}>{value ? <Bar value={value} most={most} /> : null}</td>
      <td className={NUMBER}>{now}</td>
      {before ? <td className={NUMBER}>{then}</td> : null}
    </tr>
  );
  const choiceRow = (choice: string) =>
    row(
      choice,
      choiceLabel(question, choice),
      countOf(period, choice),
      cell(period, choice),
      before ? cell(before, choice) : '',
    );
  const counts = (
    <Card id={id} title={title} flush>
      {periods.length > 1 ? (
        <div className="max-w-60 px-card pb-stack">
          <SelectField
            id={`${id}-period`}
            label="기간"
            value={chosen}
            onChange={(event) => setChosen(Number(event.target.value))}
          >
            {periods.map((entry, index) => (
              <option key={entry.startsOn} value={index}>
                {periodLabel(entry)}
              </option>
            ))}
          </SelectField>
        </div>
      ) : null}
      <TableRegion label={`${title} 건수`}>
        <table className="w-full border-t border-stroke-subtle">
          <thead>
            <tr>
              <th scope="col" className={TH}>
                {column}
              </th>
              <th scope="col" className={`${TH} w-1/3 max-sm:hidden`}>
                분포
              </th>
              <th scope="col" className={`${TH} text-right`}>
                {periodLabel(period)}
              </th>
              {before ? (
                <th scope="col" className={`${TH} text-right`}>
                  {periodLabel(before)}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-stroke-row">
            {choices.filter((choice) => choice !== NOT_CHOSEN).map(choiceRow)}
            {small.some((value) => value !== null)
              ? row(
                  'small',
                  `적게 고른 ${column} 합계`,
                  small[0] ?? null,
                  count(small[0] ?? 0),
                  count(small[1] ?? 0),
                )
              : null}
            {choices.includes(NOT_CHOSEN) ? choiceRow(NOT_CHOSEN) : null}
          </tbody>
          <tfoot className="border-t border-stroke-subtle">
            <tr>
              <th scope="row" className={`${TD} text-left font-semibold`}>
                전체
              </th>
              <td className="max-sm:hidden" />
              <td className={`${NUMBER} font-semibold`}>{count(period.total)}</td>
              {before ? <td className={`${NUMBER} font-semibold`}>{count(before.total)}</td> : null}
            </tr>
          </tfoot>
        </table>
      </TableRegion>
    </Card>
  );
  if (notes === null) return counts;
  const written = notes.find(
    (entry) =>
      entry.survey === question.survey &&
      entry.question === question.question &&
      entry.startsOn === period.startsOn,
  );
  return (
    <>
      {counts}
      <FeedbackNotes
        key={period.startsOn}
        id={`${id}-notes`}
        title={`${notesTitle} · ${periodLabel(period)}`}
        notes={written?.notes ?? []}
      />
    </>
  );
}
