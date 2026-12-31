import type { ContentMeasureStatus, SanctionKind } from './enforcement-record.js';

export const SANCTION_SEVERITIES = ['MINOR', 'MAJOR', 'CRITICAL'] as const;
export type SanctionSeverity = (typeof SANCTION_SEVERITIES)[number];

/** The kinds an operator picks as a step. Feedback is the first notice of a mismatch and no step (RPR-Q9). */
export const SANCTION_STEP_KINDS = [
  'WARNING',
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
] as const satisfies readonly SanctionKind[];
export type SanctionStepKind = (typeof SANCTION_STEP_KINDS)[number];

/**
 * How long a suspension of each severity lasts (docs/policies/incident-enforcement.md sanction ladder). An immediate
 * suspension has no end: an operator lifts it or turns it into a permanent ban.
 */
export const SUSPENSION_DAYS = { MINOR: 7, MAJOR: 30, CRITICAL: null } as const satisfies Record<
  SanctionSeverity,
  number | null
>;

const LADDERS: Record<SanctionSeverity, readonly SanctionStepKind[]> = {
  MINOR: ['WARNING', 'CONTENT_RESTRICTION', 'SUSPENSION', 'PERMANENT_BAN'],
  MAJOR: ['CONTENT_RESTRICTION', 'SUSPENSION', 'PERMANENT_BAN'],
  CRITICAL: ['SUSPENSION', 'PERMANENT_BAN'],
};

const DAY_MS = 24 * 60 * 60 * 1_000;

/** How far back a step looks: as long as an enforcement record is kept (data-retention.md DR-R5). */
export const SANCTION_HISTORY_DAYS = 3 * 365;

export function sanctionHistoryStart(now: Date): Date {
  return new Date(now.getTime() - SANCTION_HISTORY_DAYS * DAY_MS);
}

/** When a suspension that starts now ends; null for one that an operator has to lift. */
export function suspensionEnd(severity: SanctionSeverity, startsAt: Date): Date | null {
  const days = SUSPENSION_DAYS[severity];
  return days === null ? null : new Date(startsAt.getTime() + days * DAY_MS);
}

export interface SanctionHistory {
  readonly sanctions: readonly {
    readonly kind: SanctionKind;
    readonly severity: SanctionSeverity;
    readonly createdAt: Date;
    readonly revokedAt: Date | null;
  }[];
  readonly contentMeasures: readonly {
    readonly status: ContentMeasureStatus;
    readonly createdAt: Date;
  }[];
}

/**
 * The next step for a violation: the first step of its ladder that is heavier than anything the member got for the same
 * severity in the last three years, or the last step when nothing is. A sanction of another severity does not count,
 * except a permanent ban: nothing is lighter than what already holds. A revoked sanction, feedback and a restored text
 * count for nothing. A text that was hidden or deleted counts as a warning, a step of the minor ladder only. The operator
 * decides; another step needs a reason.
 */
export function suggestSanctionStep(
  severity: SanctionSeverity,
  history: SanctionHistory,
  now: Date,
): SanctionStepKind {
  const since = sanctionHistoryStart(now).getTime();
  const past = [
    ...history.sanctions.flatMap((sanction) =>
      sanction.revokedAt === null &&
      sanction.createdAt.getTime() >= since &&
      (sanction.severity === severity || sanction.kind === 'PERMANENT_BAN')
        ? [weightOf(sanction.kind)]
        : [],
    ),
    ...history.contentMeasures.flatMap(({ status, createdAt }) =>
      status !== 'RESTORED' && createdAt.getTime() >= since ? [weightOf('WARNING')] : [],
    ),
  ];
  const heaviest = Math.max(-1, ...past);
  return LADDERS[severity].find((kind) => weightOf(kind) > heaviest) ?? 'PERMANENT_BAN';
}

/** Feedback is not in the list, so it weighs less than every step. */
function weightOf(kind: SanctionKind): number {
  return (SANCTION_STEP_KINDS as readonly SanctionKind[]).indexOf(kind);
}
