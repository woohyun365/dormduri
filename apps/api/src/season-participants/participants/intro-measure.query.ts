import type { ContentMeasureNotice } from '@repo/shared/social-safety';
import { toEnforcementNoticeId } from '@repo/safety-util';
import type { DbClient } from '../application/season-participant-use-case.deps.js';

/**
 * What the author reads next to their own hidden intro: when it was hidden and the notice to open.
 * The measure names the participation, so the current profile and its history copies share one.
 */
export async function findIntroMeasure(
  db: Pick<DbClient, 'contentMeasure'>,
  profile: { participantId: string; introHiddenAt: Date | null } | null | undefined,
): Promise<ContentMeasureNotice | undefined> {
  if (!profile?.introHiddenAt) return undefined;
  const measure = await db.contentMeasure.findFirst({
    where: {
      targetType: 'SEASON_PROFILE_INTRO',
      targetId: profile.participantId,
      status: 'HIDDEN',
    },
    select: { id: true, hiddenAt: true },
  });
  if (!measure) return undefined;
  return {
    hiddenAt: measure.hiddenAt.toISOString(),
    enforcementNoticeId: toEnforcementNoticeId({ type: 'content-measure', recordId: measure.id }),
  };
}
