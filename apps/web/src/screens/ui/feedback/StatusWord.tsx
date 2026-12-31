import type { ReactNode } from 'react';
import type { BadgeTone } from './StatusBadge';

// A status on a page without boxes (Owner 2026-12-28): the word itself in its tone, with no pill around it. The tone adds
// to the word and never stands for it.
const look: Record<BadgeTone, string> = {
  neutral: 'text-fg-quiet',
  brand: 'text-fg-brand',
  caution: 'text-fg-caution',
  positive: 'text-fg-positive',
  danger: 'text-fg-danger',
};

export function StatusWord({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`font-semibold ${look[tone]}`}>{children}</span>;
}
