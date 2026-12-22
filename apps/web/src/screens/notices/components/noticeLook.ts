import type { NoticeSeverity } from '@repo/shared/notices';
import { CircleAlert, Megaphone, TriangleAlert, Wrench, type LucideIcon } from 'lucide-react';

/** A notice kind's icon; each kind has its own, so the kind never rests on color alone. */
export const noticeIcons: Record<NoticeSeverity, LucideIcon> = {
  INFO: Megaphone,
  WARNING: TriangleAlert,
  CRITICAL: CircleAlert,
  MAINTENANCE: Wrench,
};
