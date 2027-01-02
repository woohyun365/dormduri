import { randomInt, randomUUID } from 'node:crypto';
import {
  enforceMemberNickname,
  findMemberIdByNickname,
  parseNicknameValue,
  readMemberNicknames,
  readNicknameRestoration,
  restoreMemberNickname,
  toNicknameValue,
  type NicknameValue,
} from '@repo/account-data-access';
import { replaceNicknameSnapshots, restoreNicknameSnapshots } from '@repo/matching-data-access';
import {
  closeNicknameReviewAsEnforced,
  readNicknameTermList,
  termsFindingNickname,
} from '@repo/moderation-data-access';
import { findRunningSeasonId, recordNicknameMeasure } from '@repo/safety-data-access';
import type { NicknameEnforceRequest, NicknameRestoreOutcome } from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';

/** With six digits, a nickname the member nickname rules allow at its full length. */
const TEMPORARY_NICKNAME_PREFIX = '회원';
const TEMPORARY_NICKNAME_DIGITS = 6;
const TEMPORARY_NICKNAME_TRIES = 10;

interface NicknameMeasureContext {
  readonly operatorAuditEventId: string;
  readonly now: Date;
}

/**
 * Replaces the nickname the operator judged with a temporary one, everywhere it is shown. The caller has written the audit
 * row and checked that the member has not withdrawn. The copies of the seasons change before the live nickname, because
 * the change record, which nobody can alter later, says whether they did.
 */
export async function replaceNickname(
  tx: BackofficeTransaction,
  input: NicknameEnforceRequest & { readonly userId: string },
  { operatorAuditEventId, now }: NicknameMeasureContext,
): Promise<{ readonly measureId: string; readonly temporaryNickname: string }> {
  const { userId, expectedNickname, reason, category } = input;
  const [member] = await readMemberNicknames(tx, [userId]);
  if (member?.nickname !== expectedNickname) {
    throw new BackofficeApiError('conflict', 'the member changed the nickname since');
  }
  const current = toNicknameValue(member.nickname);
  const temporary = await findTemporaryNickname(tx);
  const nicknameChangeId = randomUUID();
  const { id: contentMeasureId } = await recordNicknameMeasure(tx, {
    targetUserId: userId,
    nicknameChangeId,
    seasonId: await findRunningSeasonId(tx, userId, now),
    reason: category,
    operatorAuditEventId,
    now,
  });
  await enforceMemberNickname(tx, {
    userId,
    nicknameChangeId,
    contentMeasureId,
    operatorAuditEventId,
    current,
    temporary,
    reason,
    seasonProfileSnapshotUpdated: await replaceNicknameSnapshots(tx, {
      userId,
      from: current,
      to: temporary,
      now,
    }),
    now,
  });
  await closeNicknameReviewAsEnforced(tx, { userId, operatorAuditEventId, now });
  return { measureId: contentMeasureId, temporaryNickname: temporary.nickname };
}

/** Puts back what a nickname measure replaced; the copies of the seasons go back even when the live nickname stays. */
export async function putNicknameBack(
  tx: BackofficeTransaction,
  measure: {
    readonly userId: string;
    readonly contentMeasureId: string;
    readonly nicknameChangeId: string;
  },
  { operatorAuditEventId, now }: NicknameMeasureContext,
): Promise<NicknameRestoreOutcome> {
  const { userId, contentMeasureId, nicknameChangeId } = measure;
  const { temporary, original, originalTaken, outcome } = await readNicknameRestoration(tx, {
    userId,
    nicknameChangeId,
  });
  const seasonProfileSnapshotUpdated = await restoreNicknameSnapshots(tx, {
    userId,
    from: temporary,
    to: original,
    originalTaken,
    now,
  });
  if (outcome === 'RESTORED') {
    await restoreMemberNickname(tx, {
      userId,
      contentMeasureId,
      operatorAuditEventId,
      temporary,
      original,
      seasonProfileSnapshotUpdated,
      now,
    });
  }
  return outcome;
}

/** A nickname the member rules allow and no member uses. One another member takes at the same moment still fails. */
async function findTemporaryNickname(tx: BackofficeTransaction): Promise<NicknameValue> {
  const terms = await readNicknameTermList(tx);
  for (let attempt = 0; attempt < TEMPORARY_NICKNAME_TRIES; attempt += 1) {
    const digits = String(randomInt(10 ** TEMPORARY_NICKNAME_DIGITS)).padStart(
      TEMPORARY_NICKNAME_DIGITS,
      '0',
    );
    const candidate = parseNicknameValue(`${TEMPORARY_NICKNAME_PREFIX}${digits}`);
    if (
      candidate === null ||
      termsFindingNickname({ nickname: candidate.nickname, synthetic: false }, terms).length > 0
    ) {
      continue;
    }
    if ((await findMemberIdByNickname(tx, candidate.nickname)) === null) return candidate;
  }
  throw new BackofficeApiError('conflict', 'no temporary nickname is free');
}
