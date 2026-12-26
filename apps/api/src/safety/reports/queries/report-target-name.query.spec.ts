import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '#platform/database/prisma.service.js';
import { ReportTargetNameQuery } from './report-target-name.query.js';

type Target = Parameters<ReportTargetNameQuery['findByReport']>[0][number];

function target(input: Partial<Target> = {}): Target {
  return {
    id: 'report-1',
    targetUserId: 'member-1',
    targetParticipantId: 'participant-1',
    targetSnapshot: { targetKind: 'PROFILE', targetDisplayName: '접수한 이름' },
    ...input,
  };
}

function setup(input: { present?: readonly string[]; season?: Readonly<Record<string, string>> }) {
  const findProfiles = vi.fn().mockResolvedValue(
    Object.entries(input.season ?? {}).map(([participantId, nicknameSnapshot]) => ({
      participantId,
      nicknameSnapshot,
    })),
  );
  const prisma = {
    userAccount: {
      findMany: vi.fn().mockResolvedValue((input.present ?? ['member-1']).map((id) => ({ id }))),
    },
    seasonParticipantProfile: { findMany: findProfiles },
  } as unknown as PrismaService;
  return { query: new ReportTargetNameQuery(prisma), findProfiles };
}

const withoutKept = { targetKind: 'PROFILE' };

describe('ReportTargetNameQuery', () => {
  it('탈퇴한 상대는 저장한 닉네임이 있어도 탈퇴로만 알린다', async () => {
    const { query } = setup({ present: [], season: { 'participant-1': '시즌 이름' } });

    expect((await query.findByReport([target()])).get('report-1')).toEqual({ withdrawn: true });
  });

  it('접수 때 저장한 닉네임이 시즌 닉네임보다 먼저고, 이때 시즌 닉네임은 읽지 않는다', async () => {
    const { query, findProfiles } = setup({ season: { 'participant-1': '시즌 이름' } });

    expect((await query.findByReport([target()])).get('report-1')).toEqual({
      withdrawn: false,
      nickname: '접수한 이름',
    });
    expect(findProfiles).not.toHaveBeenCalled();
  });

  it.each([
    ['없으면', withoutKept],
    ['비어 있으면', { ...withoutKept, targetDisplayName: '  ' }],
  ])('저장한 닉네임이 %s 시즌 닉네임을 쓴다', async (_case, targetSnapshot) => {
    const { query } = setup({ season: { 'participant-1': '시즌 이름' } });

    expect((await query.findByReport([target({ targetSnapshot })])).get('report-1')).toEqual({
      withdrawn: false,
      nickname: '시즌 이름',
    });
  });

  it.each([
    ['시즌 닉네임이 없는', target({ targetSnapshot: withoutKept })],
    ['시즌 참여자가 아닌', target({ targetSnapshot: null, targetParticipantId: null })],
  ])('%s 상대는 이름을 비워 대체 문구를 쓰게 한다', async (_case, report) => {
    const { query } = setup({});

    expect((await query.findByReport([report])).get('report-1')).toEqual({
      withdrawn: false,
      nickname: null,
    });
  });
});
