import type { Prisma } from '@repo/database/client';
import { parseEnforcementNoticeId, sanctionNoticeStatus } from '@repo/safety-util';
import type {
  NotificationEnforcementMailMeasure,
  NotificationEnforcementMailRef,
} from '#engagement/notifications/application/ports/notification-enforcement-mail.port.js';

type EnforcementMailMeasureClient = Pick<Prisma.TransactionClient, 'sanction'>;

/**
 * The member's own suspension or permanent ban behind a notice, read right before its mail goes
 * (docs/policies/notification-inbox.md NI-R17). Null once it was revoked or replaced, or ended, so that a late mail does
 * not tell of a restriction that no longer holds.
 */
export async function readEnforcementMailMeasure(
  client: EnforcementMailMeasureClient,
  { recipientUserId, enforcementNoticeId }: NotificationEnforcementMailRef,
  now: Date,
): Promise<NotificationEnforcementMailMeasure | null> {
  const ref = parseEnforcementNoticeId(enforcementNoticeId);
  if (ref?.type !== 'sanction') return null;
  const sanction = await client.sanction.findFirst({
    where: { id: ref.recordId, targetUserId: recipientUserId },
    select: { kind: true, endsAt: true, revokedAt: true },
  });
  if (!sanction || sanctionNoticeStatus(sanction, now) !== 'ACTIVE') return null;
  if (sanction.kind === 'PERMANENT_BAN') return { kind: 'PERMANENT_BAN' };
  return sanction.kind === 'SUSPENSION' ? { kind: 'SUSPENSION', until: sanction.endsAt } : null;
}
