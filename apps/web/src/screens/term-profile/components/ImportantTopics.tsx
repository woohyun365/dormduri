'use client';

import { useId, useState, type Ref } from 'react';
import {
  MAX_IMPORTANT_TOPICS,
  TOPICS,
  mustMatchChoices,
  type TermProfileAnswers,
  type Topic,
} from '../model/answers';
import { registrationCopy as copy, topicNames } from '../model/copy';
import { tile } from './AnswerChoices';
import { panel } from './looks';

// What matters most to the member, up to two, and for each of them that a wish was made on, whether a roommate must meet it.
// With two picked a third is not taken, and the line over them says why; a screen reader hears it on each of the others.
export function ImportantTopics({
  labelledBy,
  firstRef,
  answers,
  onToggle,
  onToggleMustMatch,
}: {
  labelledBy: string;
  /** The first topic, which takes the focus while none is picked. */
  firstRef?: Ref<HTMLInputElement>;
  answers: TermProfileAnswers;
  onToggle: (topic: Topic) => void;
  onToggleMustMatch: (topic: Topic) => void;
}) {
  const id = useId();
  const picked = answers.importantTopics;
  const full = picked.length >= MAX_IMPORTANT_TOPICS;
  const [refused, setRefused] = useState(false);
  const choices = mustMatchChoices(answers);
  return (
    <>
      <p id={`${id}-note`} role="status" className="mt-1.5 text-body text-fg-quiet">
        {refused && full ? copy.topicsFull : copy.topicsNote}
      </p>
      <div
        role="group"
        aria-labelledby={labelledBy}
        aria-describedby={`${id}-note`}
        className="mt-4.5 flex flex-wrap gap-2.5"
      >
        {TOPICS.map((topic, at) => {
          const on = picked.includes(topic);
          return (
            <label
              key={topic}
              className={`relative flex scroll-my-16 items-center px-4.5 has-focus-visible:focus-ring forced-colors:border ${tile}`}
            >
              <input
                ref={at === 0 ? firstRef : undefined}
                type="checkbox"
                checked={on}
                aria-disabled={full && !on ? 'true' : undefined}
                aria-describedby={full && !on ? `${id}-full` : undefined}
                onChange={() => {
                  setRefused(full && !on);
                  onToggle(topic);
                }}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
              {topicNames[topic]}
            </label>
          );
        })}
      </div>
      <p id={`${id}-full`} className="sr-only">
        {copy.topicsFull}
      </p>
      {choices.length > 0 ? (
        <div className={`mt-5.5 px-5 py-3.5 ${panel}`}>
          {/* The rows are as tall as a finger, and the words stand as near to the edge and the line under them as they look. */}
          <div className="-my-2.25">
            {choices.map((topic) => (
              <MustMatchSwitch
                key={topic}
                label={copy.mustMatch(topic)}
                describedBy={`${id}-must`}
                on={answers.mustMatchTopics.includes(topic)}
                onToggle={() => onToggleMustMatch(topic)}
              />
            ))}
          </div>
          <p id={`${id}-must`} className="pr-16 text-body-sm text-fg-quiet">
            {copy.mustMatchNote}
          </p>
        </div>
      ) : null}
    </>
  );
}

function MustMatchSwitch({
  label,
  describedBy,
  on,
  onToggle,
}: {
  label: string;
  describedBy: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-describedby={describedBy}
      onClick={onToggle}
      className="group flex min-h-target-primary w-full items-center justify-between gap-3.5 rounded-control text-left text-body font-semibold focus-visible:focus-ring"
    >
      {label}
      <span
        aria-hidden="true"
        className="flex h-7.5 w-12.5 shrink-0 items-center rounded-full bg-stroke-neutral p-0.75 transition-colors duration-fade group-aria-checked:bg-brand-solid forced-colors:border"
      >
        <span className="size-6 rounded-full bg-fg-on-brand transition-transform duration-fade group-aria-checked:translate-x-5 forced-colors:border-4" />
      </span>
    </button>
  );
}
