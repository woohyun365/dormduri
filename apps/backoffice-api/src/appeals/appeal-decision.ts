import type {
  BackofficeAppealDecisionRequest,
  MemberMeasure,
  NicknameRestoreOutcome,
} from '@repo/shared/backoffice';
import type { SupportAppealOutcome } from '@repo/shared/support';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { MemberNotice } from '../sanctions/member-notices.js';
import {
  applyContentRestoration,
  applySanctionReplacement,
  applySanctionRevocation,
  type MeasureContext,
} from '../sanctions/sanction-commands.js';

/** What a decision did to the measure: the outcome the appeal keeps and what the member hears besides it. */
interface AppliedDecision {
  readonly outcome: SupportAppealOutcome;
  readonly notices: readonly MemberNotice[];
  /** What taking back a replaced nickname did to the live one. */
  readonly nicknameRestore?: NicknameRestoreOutcome;
}

/**
 * What an operator did to the measure before the appeal was decided, or null while it stands as it was imposed. One that
 * ended by itself and a text deleted after its appeal time stand.
 */
export function outcomeBeforeDecision(measure: MemberMeasure | null): SupportAppealOutcome | null {
  switch (measure?.state) {
    case 'REPLACED':
      return 'CHANGED';
    case 'REVOKED':
    case 'RESTORED':
      return 'REVOKED';
    default:
      return null;
  }
}

/**
 * Does to the measure what the operator decided, in the transaction of the decision. The appeal must not end with an
 * outcome that is not true of the measure, so one an operator took back or replaced before ends as `ALREADY_CLOSED` only,
 * and one that is erased can only be upheld.
 */
export async function applyAppealDecision(
  tx: BackofficeTransaction,
  request: BackofficeAppealDecisionRequest,
  measure: MemberMeasure | null,
  context: MeasureContext,
): Promise<AppliedDecision> {
  const before = outcomeBeforeDecision(measure);
  if ((before !== null) !== (request.decision === 'ALREADY_CLOSED')) {
    throw new BackofficeApiError('conflict', 'the measure is not as the operator saw it');
  }
  if (before !== null) return { outcome: before, notices: [] };
  if (request.decision === 'REVOKED' && measure) {
    const { reason } = request;
    const { notices, nicknameRestore } =
      measure.record === 'SANCTION'
        ? await applySanctionRevocation(tx, { sanctionId: measure.id, reason }, context)
        : await applyContentRestoration(tx, { measureId: measure.id, reason }, context);
    return { outcome: 'REVOKED', notices: besideDecision(notices), nicknameRestore };
  }
  if (request.decision === 'CHANGED' && measure?.record === 'SANCTION') {
    const { reason, measure: next } = request;
    const { notices } = await applySanctionReplacement(
      tx,
      { sanctionId: measure.id, reason, measure: next },
      context,
    );
    return { outcome: 'CHANGED', notices: besideDecision(notices) };
  }
  if (request.decision === 'UPHELD') return { outcome: 'UPHELD', notices: [] };
  throw new BackofficeApiError('conflict', 'the measure cannot be decided this way');
}

/**
 * The decision itself says that the old measure is gone. A new one is told on its own, and so is what became of a nickname
 * (notification-inbox.md NI-R13).
 */
function besideDecision(notices: readonly MemberNotice[]): readonly MemberNotice[] {
  return notices.filter(({ kind }) => kind !== 'ENFORCEMENT_LIFTED');
}
