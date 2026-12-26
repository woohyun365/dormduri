import { Injectable } from '@nestjs/common';
import { PrismaService } from '#platform/database/prisma.service.js';
import { findWithdrawnMemberIds } from '#user/members/context/member-context.reader.js';
import type { ReportListRecord } from '../repositories/report.repository.js';

type ReportTarget = Pick<
  ReportListRecord,
  'id' | 'targetUserId' | 'targetParticipantId' | 'targetSnapshot'
>;

/** Whom a report names to the member who made it; a nickname of null leaves the words for the kind of target. */
export type ReportTargetName = { withdrawn: true } | { withdrawn: false; nickname: string | null };

/**
 * The reported members by report id. The nickname is the one intake kept, so it stays when an operator replaces the
 * nickname later. A report from before intake kept one for every target takes the nickname the season has now.
 */
@Injectable()
export class ReportTargetNameQuery {
  constructor(private readonly prisma: PrismaService) {}

  async findByReport(
    reports: readonly ReportTarget[],
  ): Promise<ReadonlyMap<string, ReportTargetName>> {
    const userIds = reports.flatMap(({ targetUserId }) => targetUserId ?? []);
    const [withdrawnIds, seasonNicknames] = await Promise.all([
      findWithdrawnMemberIds(this.prisma, [...new Set(userIds)]),
      this.findSeasonNicknames(
        reports.flatMap(({ targetParticipantId, targetSnapshot }) =>
          targetParticipantId && !readKeptNickname(targetSnapshot) ? targetParticipantId : [],
        ),
      ),
    ]);
    return new Map(
      reports.map(
        ({ id, targetUserId, targetParticipantId, targetSnapshot }): [string, ReportTargetName] => {
          if (targetUserId && withdrawnIds.has(targetUserId)) return [id, { withdrawn: true }];
          const nickname =
            readKeptNickname(targetSnapshot) ??
            (targetParticipantId ? seasonNicknames.get(targetParticipantId) : null) ??
            null;
          return [id, { withdrawn: false, nickname }];
        },
      ),
    );
  }

  private async findSeasonNicknames(
    participantIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    if (participantIds.length === 0) return new Map();
    const profiles = await this.prisma.seasonParticipantProfile.findMany({
      where: { participantId: { in: [...new Set(participantIds)] } },
      select: { participantId: true, nicknameSnapshot: true },
    });
    return new Map(
      profiles.map(({ participantId, nicknameSnapshot }) => [participantId, nicknameSnapshot]),
    );
  }
}

function readKeptNickname(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const value = (snapshot as { targetDisplayName?: unknown }).targetDisplayName;
  return typeof value === 'string' ? value.trim() || null : null;
}
