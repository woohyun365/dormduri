import { describe, expect, it, vi } from 'vitest';
import { readAcademicIdentityEditState } from './academic-identity-edit.query.js';

const NOW = new Date('2026-05-23T00:00:00.000Z');

interface Member {
  /** Seasons in the order the query asks: the current one, then the next one. */
  currentYear?: number;
  nextYear?: number;
  allowance?: {
    academicYear: number;
    collegeChangeRemaining: number;
    birthYearCorrectionRemaining: number;
  };
  registeredBefore?: boolean;
  lockedBySeason?: boolean;
}

function read({
  currentYear,
  nextYear,
  allowance,
  registeredBefore = false,
  lockedBySeason = false,
}: Member) {
  const season = (academicYear?: number) => (academicYear ? { academicYear } : null);
  const client = {
    season: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce(season(currentYear))
        .mockResolvedValueOnce(season(nextYear)),
    },
    userAcademicIdentityChangeAllowance: {
      findUnique: vi.fn().mockResolvedValue(allowance ?? null),
    },
    seasonParticipant: {
      findMany: vi.fn().mockResolvedValue(registeredBefore ? [{ id: 'participant-1' }] : []),
    },
    seasonParticipantProfileHistory: {
      findFirst: vi.fn().mockResolvedValue(registeredBefore ? { id: 'history-1' } : null),
    },
  };
  const state = readAcademicIdentityEditState(client as never, {
    userId: 'user-1',
    campus: 'CHUNCHEON',
    lockedBySeason,
    now: NOW,
  });
  return { client, state };
}

const allowance = (left: { college: number; birthYear: number; year?: number }) => ({
  academicYear: left.year ?? 2026,
  collegeChangeRemaining: left.college,
  birthYearCorrectionRemaining: left.birthYear,
});

describe('academic identity edit state', () => {
  it('등록한 적 없고 정정 기회가 남은 회원은 막힌 이유가 없다', async () => {
    await expect(read({ currentYear: 2026 }).state).resolves.toEqual({
      canEdit: true,
      unavailableReasons: [],
    });
  });

  it('시즌 잠금이면 그 이유만 보내고 정정 기회를 읽지 않는다', async () => {
    const { client, state } = read({
      currentYear: 2026,
      registeredBefore: true,
      lockedBySeason: true,
    });

    await expect(state).resolves.toEqual({
      canEdit: false,
      unavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
    });
    expect(client.userAcademicIdentityChangeAllowance.findUnique).not.toHaveBeenCalled();
    expect(client.season.findFirst).not.toHaveBeenCalled();
    expect(client.seasonParticipant.findMany).not.toHaveBeenCalled();
  });

  it('등록한 적이 있으면 출생 연도만 막히고 단과대는 고칠 수 있다', async () => {
    await expect(read({ currentYear: 2026, registeredBefore: true }).state).resolves.toEqual({
      canEdit: true,
      unavailableReasons: ['BIRTH_YEAR_LOCKED_AFTER_REGISTRATION'],
    });
  });

  it('운영자가 연 출생 연도 정정이 남아 있으면 등록한 뒤에도 막히지 않는다', async () => {
    const { state } = read({
      currentYear: 2026,
      registeredBefore: true,
      allowance: allowance({ college: 1, birthYear: 1 }),
    });

    await expect(state).resolves.toEqual({ canEdit: true, unavailableReasons: [] });
  });

  it('이번 학년도 단과대 정정을 썼으면 단과대만 막힌다', async () => {
    const { state } = read({
      currentYear: 2026,
      allowance: allowance({ college: 0, birthYear: 0 }),
    });

    await expect(state).resolves.toEqual({
      canEdit: true,
      unavailableReasons: ['COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED'],
    });
  });

  it('지난 학년도에 쓴 단과대 정정은 이번 학년도를 막지 않는다', async () => {
    const { state } = read({
      currentYear: 2026,
      allowance: allowance({ college: 0, birthYear: 0, year: 2025 }),
    });

    await expect(state).resolves.toEqual({ canEdit: true, unavailableReasons: [] });
  });

  it('지금 시즌이 없으면 다음 시즌의 학년도로 정한다', async () => {
    const { state } = read({
      nextYear: 2027,
      allowance: allowance({ college: 0, birthYear: 0, year: 2027 }),
    });

    await expect(state).resolves.toMatchObject({
      unavailableReasons: ['COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED'],
    });
  });

  it('지금 시즌도 다음 시즌도 없으면 단과대를 바꿀 학년도가 없다고 알린다', async () => {
    await expect(read({}).state).resolves.toEqual({
      canEdit: true,
      unavailableReasons: ['ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE'],
    });
  });

  it('단과대와 출생 연도가 함께 막히면 두 이유를 보내고 고칠 수 없다고 알린다', async () => {
    const { state } = read({
      currentYear: 2026,
      registeredBefore: true,
      allowance: allowance({ college: 0, birthYear: 0 }),
    });

    await expect(state).resolves.toEqual({
      canEdit: false,
      unavailableReasons: [
        'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
        'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
      ],
    });
  });
});
