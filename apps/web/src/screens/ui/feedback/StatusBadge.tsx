import type { ReactNode } from 'react';

// A status in a row (an inquiry's state, a measure in force): a word in a pill. The tone adds a color to the word,
// never stands for it.
export type BadgeTone = 'neutral' | 'brand' | 'caution' | 'positive' | 'danger';

const look: Record<BadgeTone, string> = {
  neutral: 'border-stroke-subtle bg-layer-basement text-fg-muted',
  brand: 'border-brand-stroke bg-brand-weak text-fg-brand',
  caution: 'border-caution-stroke bg-caution-weak text-fg-caution',
  positive: 'border-positive-stroke bg-positive-weak text-fg-positive',
  danger: 'border-danger-stroke bg-danger-weak text-fg-danger',
};

export function StatusBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-label font-medium whitespace-nowrap ${look[tone]}`}
    >
      {children}
    </span>
  );
}
