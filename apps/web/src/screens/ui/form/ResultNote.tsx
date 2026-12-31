import { CircleAlert, TriangleAlert } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

const look = {
  danger: { icon: CircleAlert, color: 'text-fg-danger' },
  caution: { icon: TriangleAlert, color: 'text-fg-caution' },
} as const;

// Why what was pressed failed or cannot be done now, right over the button that was pressed (Owner 2026-12-31): an icon and
// words without a face, so the button stays the heaviest thing there. The tone is in the icon's shape as well as the color.
// What the page itself goes on telling beside its body is a Callout, and what takes the body's place is a picture
// (feedback/NothingHere.tsx).
export function ResultNote({
  tone,
  title,
  detail,
  id,
  focusRef,
}: {
  tone: keyof typeof look;
  title: ReactNode;
  detail?: ReactNode;
  id?: string;
  /** Lets the screen move focus to the words; they stay out of the Tab order. */
  focusRef?: Ref<HTMLDivElement>;
}) {
  const { icon: Icon, color } = look[tone];
  return (
    <div
      id={id}
      ref={focusRef}
      role="alert"
      tabIndex={focusRef ? -1 : undefined}
      className="flex items-start gap-2 text-left text-body-sm break-keep focus:outline-none"
    >
      <Icon aria-hidden="true" className={`mt-px size-5 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className={`font-semibold ${color}`}>{title}</p>
        {detail ? <p className="text-fg-quiet">{detail}</p> : null}
      </div>
    </div>
  );
}
