import { stepBarCopy } from '../model/frameCopy';

// The progress of a flow over its questions: one bar per step, the steps done and the current one in the brand fill. The
// eye sees the bars alone (Owner 2026-12-28); a screen reader hears where the member is ('5단계 중 2단계') and the list of
// steps by name, the current one marked. A step may hold more than one question. Forced colors take the fills away, so
// there a bar is a line: thick for the steps done and the current one, thin for the rest.
export function StepBar({
  index,
  labels,
  name,
}: {
  /** The current step, counted from 1; one past the last when every step is done. */
  index: number;
  labels: readonly string[];
  /** The step list's name for screen readers. */
  name: string;
}) {
  return (
    <>
      <p className="sr-only">
        {index > labels.length
          ? stepBarCopy.allDone(labels.length)
          : stepBarCopy.place(index, labels.length)}
      </p>
      <ol aria-label={name} className="grid auto-cols-fr grid-flow-col gap-1.5">
        {labels.map((label, at) => (
          <li
            key={label}
            aria-current={at === index - 1 ? 'step' : undefined}
            className={`h-0.75 rounded-full ${at < index ? 'bg-brand-solid forced-colors:border-t-3' : 'bg-stroke-subtle forced-colors:border-t'}`}
          >
            <span className="sr-only">
              {label}
              {at === index - 1 ? ` (${stepBarCopy.current})` : ''}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
