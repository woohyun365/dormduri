import {
  LEGAL_CONSENT_KINDS,
  LegalAcceptanceAction,
  type LegalConsentKind,
} from '@repo/legal-contract';
import { legalEffectiveInstant } from '@repo/legal-util';
import type { Prisma } from '@repo/database/client';
import {
  legalTimelineOf,
  toLegalVersion,
  type LegalVersion,
  type LegalVersionEntry,
} from '../domain/legal-version.js';
import { findPublishedLegalVersions } from '../repositories/legal-document.repository.js';

/** The reads a reconsent check needs; a transaction client or the Prisma service both fit. */
export type LegalReconsentReadClient = Pick<
  Prisma.TransactionClient,
  'legalDocumentVersion' | 'legalAcceptanceRecord'
>;

export interface PendingConsent {
  readonly kind: LegalConsentKind;
  /** The version in effect, which covers the change of the version that asked again. */
  readonly current: LegalVersionEntry;
}

/**
 * A kind is pending when its latest version in effect that asks for consent again (R) has no AGREE
 * record from the member on R or a later version. The member then consents to the version in effect,
 * so a later version that does not ask again keeps a member who skipped R pending (legal-basis LB-R11).
 */
function pendingOf(
  versions: readonly LegalVersion[],
  agreedIds: ReadonlySet<string>,
  now: Date,
): PendingConsent[] {
  return LEGAL_CONSENT_KINDS.flatMap((kind): PendingConsent[] => {
    const inEffect = legalTimelineOf(
      versions.filter((version) => version.kind === kind),
      now,
    ).filter((entry) => entry.status !== 'scheduled');
    const asking = inEffect.find((entry) => entry.consentRequired);
    const current = inEffect.find((entry) => entry.status === 'current');
    if (!asking || !current) {
      return [];
    }
    const covered = inEffect.some(
      (entry) => entry.effectiveDate >= asking.effectiveDate && agreedIds.has(entry.id),
    );
    return covered ? [] : [{ kind: kind as LegalConsentKind, current }];
  });
}

async function readReconsentInputs(client: LegalReconsentReadClient, userId: string, now: Date) {
  const versions = (await findPublishedLegalVersions(client, LEGAL_CONSENT_KINDS, now)).map(
    toLegalVersion,
  );
  const agreed = await client.legalAcceptanceRecord.findMany({
    where: { userId, action: LegalAcceptanceAction.AGREE },
    select: { documentVersionId: true },
  });
  return { versions, agreedIds: new Set(agreed.map((record) => record.documentVersionId)) };
}

export async function findPendingConsents(
  client: LegalReconsentReadClient,
  userId: string,
  now: Date,
): Promise<PendingConsent[]> {
  const { versions, agreedIds } = await readReconsentInputs(client, userId, now);
  return pendingOf(versions, agreedIds, now);
}

/** What the Auth reconsent gate stores on a session (authentication AU-R156). */
export interface LegalReconsentGateState {
  /** The member owes reconsent now. */
  readonly pending: boolean;
  /**
   * The earliest effective time of an approved, not withdrawn version that asks again and is not in effect yet.
   * Once signup is open, approval comes at least 7 days before that time (LB-R10), so a session signed in or renewed
   * since then knows it. Before that a version may take effect the next day, but no member owes reconsent.
   */
  readonly nextCheckAt: Date | null;
}

/** When the approved, not withdrawn versions that ask again take effect. */
export interface LegalReconsentSchedule {
  /** The latest of them already in effect; a member judged before it must be judged again. */
  readonly latestEffectiveAt: Date | null;
  /** The earliest of them not in effect yet. */
  readonly nextEffectiveAt: Date | null;
}

function reconsentScheduleOf(versions: readonly LegalVersion[], now: Date): LegalReconsentSchedule {
  const instants = versions
    .filter((version) => version.consentRequired)
    .map((version) => legalEffectiveInstant(version.effectiveDate))
    .sort((left, right) => left.getTime() - right.getTime());
  return {
    latestEffectiveAt: instants.findLast((instant) => instant.getTime() <= now.getTime()) ?? null,
    nextEffectiveAt: instants.find((instant) => instant.getTime() > now.getTime()) ?? null,
  };
}

/**
 * The effective times the open realtime connections are judged against (authentication AU-R163). A session signed in
 * before a version was approved does not carry that version's time in its own check time.
 */
export async function readLegalReconsentSchedule(
  client: Pick<Prisma.TransactionClient, 'legalDocumentVersion'>,
  now: Date,
): Promise<LegalReconsentSchedule> {
  const versions = await findPublishedLegalVersions(client, LEGAL_CONSENT_KINDS, now);
  return reconsentScheduleOf(versions.map(toLegalVersion), now);
}

export async function readLegalReconsentGate(
  client: LegalReconsentReadClient,
  userId: string,
  now: Date,
): Promise<LegalReconsentGateState> {
  const { versions, agreedIds } = await readReconsentInputs(client, userId, now);
  return {
    pending: pendingOf(versions, agreedIds, now).length > 0,
    nextCheckAt: reconsentScheduleOf(versions, now).nextEffectiveAt,
  };
}
