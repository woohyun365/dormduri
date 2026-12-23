import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/prisma.service.js';

export interface RecordSeason {
  id: string;
  label: string;
}

/** The season name on a member's report and enforcement records. */
export function resolveRecordSeasonLabel(season: {
  name: string;
  academicYear: number;
  semester: number;
}): string {
  const name = season.name.trim();
  if (name.length > 0) return name.slice(0, 80);
  return `${season.academicYear}년 ${season.semester}학기`;
}

@Injectable()
export class RecordSeasonQuery {
  constructor(private readonly prisma: PrismaService) {}

  /** The seasons that still exist among the ids, latest matching start first. */
  async findByIds(seasonIds: readonly string[]): Promise<RecordSeason[]> {
    if (seasonIds.length === 0) return [];
    const seasons = await this.prisma.season.findMany({
      where: { id: { in: [...seasonIds] } },
      orderBy: [{ matchingStartDate: 'desc' }, { id: 'desc' }],
      select: { id: true, name: true, academicYear: true, semester: true },
    });
    return seasons.map((season) => ({ id: season.id, label: resolveRecordSeasonLabel(season) }));
  }
}
