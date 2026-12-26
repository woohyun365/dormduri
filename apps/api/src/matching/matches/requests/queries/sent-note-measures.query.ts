import type { ContentMeasureNotice } from '@repo/shared/social-safety';
import { toEnforcementNoticeId } from '@repo/safety-util';
import type { Prisma } from '@repo/database/client';
import type { MatchRequestRecord } from '../persistence/match-request.select.js';

/** What the sender reads next to their own hidden note, by request id. Received requests are left out. */
export async function findSentNoteMeasures(
  db: Pick<Prisma.TransactionClient, 'contentMeasure'>,
  requests: ReadonlyArray<
    Pick<MatchRequestRecord, 'id' | 'requesterParticipantId' | 'noteHiddenAt'>
  >,
  viewerParticipantId: string,
): Promise<ReadonlyMap<string, ContentMeasureNotice>> {
  const hiddenSentIds = requests
    .filter(
      (request) =>
        request.noteHiddenAt !== null && request.requesterParticipantId === viewerParticipantId,
    )
    .map((request) => request.id);
  if (hiddenSentIds.length === 0) return new Map();

  const measures = await db.contentMeasure.findMany({
    where: { targetType: 'MATCH_REQUEST_NOTE', targetId: { in: hiddenSentIds }, status: 'HIDDEN' },
    select: { id: true, targetId: true, hiddenAt: true },
  });
  return new Map(
    measures.map((measure) => [
      measure.targetId,
      {
        hiddenAt: measure.hiddenAt.toISOString(),
        enforcementNoticeId: toEnforcementNoticeId({
          type: 'content-measure',
          recordId: measure.id,
        }),
      },
    ]),
  );
}
