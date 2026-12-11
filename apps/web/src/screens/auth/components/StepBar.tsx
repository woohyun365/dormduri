import { stepBarCopy } from '../model/frameCopy';

// The progress of a flow above its title (signup): "2/4" and the step's name, then one bar per step, the
// steps done and the current one in the brand fill. Screen readers hear the list of steps by name, the
// current one marked.
export function StepBar({
  index,
  labels,
  name,
}: {
  /** The current step, counted from 1. */
  index: number;
  labels: readonly string[];
  /** The step list's name for screen readers. */
  name: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-sm text-fg-muted">
        <span className="font-medium text-fg-brand">
          {index}/{labels.length}
        </span>{' '}
        {labels[index - 1]}
      </p>
      <ol aria-label={name} className="grid auto-cols-fr grid-flow-col gap-1">
        {labels.map((label, at) => (
          <li
            key={label}
            aria-current={at === index - 1 ? 'step' : undefined}
            className={`h-1 rounded-full ${at < index ? 'bg-brand-solid' : 'bg-stroke-subtle'}`}
          >
            <span className="sr-only">
              {label}
              {at === index - 1 ? ` (${stepBarCopy.current})` : ''}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
