import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  grantAcademicChange,
  hasSeasonRegistration,
  MemberAcademicGrantError,
  type MemberAcademicGrantClient,
  type MemberAcademicGrantKind,
} from './academic-grant.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');

describe('academic change grant', () => {
  const answers = <T>(value: T) => vi.fn((_input: unknown) => Promise.resolve(value));
  const createClient = () => ({
    userAccount: { findUnique: answers<{ deletedAt: Date | null } | null>({ deletedAt: null }) },
    userAcademicIdentityChangeAllowance: {
      updateMany: answers({ count: 1 }),
      createMany: answers({ count: 1 }),
    },
    userProfileBasics: { updateMany: answers({ count: 1 }) },
    seasonParticipant: {
      findMany: answers([
        { id: 'participant-1', seasonId: 'season-1' },
        { id: 'participant-2', seasonId: 'season-2' },
      ]),
    },
    seasonParticipantProfileHistory: {
      findFirst: answers<{ id: string } | null>({ id: 'history-1' }),
      findMany: answers([{ participantId: 'participant-1' }]),
    },
    season: { findFirstOrThrow: answers({ academicYear: 2025 }) },
    accountChangeEvent: { create: answers({ id: 'change-1' }) },
  });
  let tx: ReturnType<typeof createClient>;
  const grant = (kind: MemberAcademicGrantKind) =>
    grantAcademicChange(tx as unknown as MemberAcademicGrantClient, {
      userId: 'member-1',
      kind,
      operatorAuditEventId: 'audit-1',
      now: NOW,
    });

  beforeEach(() => {
    tx = createClient();
  });

  it('opens the college change only on a row with none left, and marks who gave it', async () => {
    await grant('COLLEGE');

    expect(tx.userAcademicIdentityChangeAllowance.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', collegeChangeRemaining: 0 },
      data: { collegeChangeRemaining: 1, resetReason: 'OPERATOR_GRANT' },
    });
    expect(tx.userAcademicIdentityChangeAllowance.createMany).not.toHaveBeenCalled();
    expect(tx.seasonParticipant.findMany).not.toHaveBeenCalled();
  });

  it('opens the birth year correction on a row with none left and leaves its college columns', async () => {
    await grant('BIRTH_YEAR');

    expect(tx.userAcademicIdentityChangeAllowance.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', birthYearCorrectionRemaining: 0 },
      data: { birthYearCorrectionRemaining: 1 },
    });
    expect(tx.userAcademicIdentityChangeAllowance.createMany).not.toHaveBeenCalled();
  });

  it.each([
    ['CAMPUS', 'campusCorrectionRemaining'],
    ['GENDER', 'genderCorrectionRemaining'],
  ] as const)('opens the %s correction only where none is open', async (kind, chance) => {
    await grant(kind);

    expect(tx.userProfileBasics.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', [chance]: 0 },
      data: { [chance]: 1 },
    });
    expect(tx.userAcademicIdentityChangeAllowance.updateMany).not.toHaveBeenCalled();

    tx.accountChangeEvent.create.mockClear();
    tx.userProfileBasics.updateMany.mockResolvedValue({ count: 0 });
    await expect(grant(kind)).rejects.toMatchObject({ code: 'GRANT_NOT_NEEDED' });
    expect(tx.accountChangeEvent.create).not.toHaveBeenCalled();
  });

  it('makes the row of a member without one from the last season they registered in', async () => {
    tx.userAcademicIdentityChangeAllowance.updateMany.mockResolvedValue({ count: 0 });

    await grant('BIRTH_YEAR');

    expect(tx.season.findFirstOrThrow).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ['season-1'] } },
      orderBy: { academicYear: 'desc' },
      select: { academicYear: true },
    });
    expect(tx.userAcademicIdentityChangeAllowance.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [
        {
          userId: 'member-1',
          academicYear: 2025,
          collegeChangeRemaining: 1,
          birthYearCorrectionRemaining: 1,
          resetReason: 'INITIAL_CYCLE_ALLOWANCE',
        },
      ],
      skipDuplicates: true,
    });
  });

  it('writes only the audit id of the operator to the account change', async () => {
    await grant('COLLEGE');

    expect(tx.accountChangeEvent.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        userId: 'member-1',
        type: 'ACADEMIC_CHANGE_GRANTED',
        actorType: 'ADMIN',
        operatorAuditEventId: 'audit-1',
        createdAt: NOW,
      },
      select: { id: true },
    });
  });

  it.each([
    ['no account', 'MEMBER_NOT_FOUND', () => tx.userAccount.findUnique.mockResolvedValue(null)],
    [
      'a withdrawn member',
      'MEMBER_WITHDRAWN',
      () => tx.userAccount.findUnique.mockResolvedValue({ deletedAt: NOW }),
    ],
  ])('refuses %s before it writes anything', async (_name, code, arrange) => {
    arrange();

    for (const kind of ['COLLEGE', 'BIRTH_YEAR', 'CAMPUS', 'GENDER'] as const) {
      await expect(grant(kind)).rejects.toMatchObject({ name: 'MemberAcademicGrantError', code });
    }

    expect(tx.userProfileBasics.updateMany).not.toHaveBeenCalled();
    expect(tx.userAcademicIdentityChangeAllowance.updateMany).not.toHaveBeenCalled();
    expect(tx.userAcademicIdentityChangeAllowance.createMany).not.toHaveBeenCalled();
    expect(tx.accountChangeEvent.create).not.toHaveBeenCalled();
  });

  it('refuses when no row changed, and records no change', async () => {
    tx.userAcademicIdentityChangeAllowance.updateMany.mockResolvedValue({ count: 0 });
    tx.userAcademicIdentityChangeAllowance.createMany.mockResolvedValue({ count: 0 });

    await expect(grant('COLLEGE')).rejects.toThrow(MemberAcademicGrantError);
    await expect(grant('BIRTH_YEAR')).rejects.toMatchObject({ code: 'GRANT_NOT_NEEDED' });

    expect(tx.accountChangeEvent.create).not.toHaveBeenCalled();
  });

  it('refuses a birth year correction before the first season registration', async () => {
    tx.seasonParticipantProfileHistory.findFirst.mockResolvedValue(null);

    await expect(grant('BIRTH_YEAR')).rejects.toMatchObject({ code: 'GRANT_NOT_NEEDED' });

    expect(tx.userAcademicIdentityChangeAllowance.updateMany).not.toHaveBeenCalled();
    expect(tx.userAcademicIdentityChangeAllowance.createMany).not.toHaveBeenCalled();
  });

  it('knows a season registration by the profile copy it left', async () => {
    const client = tx as unknown as MemberAcademicGrantClient;
    await expect(hasSeasonRegistration(client, 'member-1')).resolves.toBe(true);
    expect(tx.seasonParticipantProfileHistory.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: {
        source: 'SEASON_REGISTRATION',
        participantId: { in: ['participant-1', 'participant-2'] },
      },
      select: { id: true },
    });

    tx.seasonParticipantProfileHistory.findFirst.mockResolvedValue(null);
    await expect(hasSeasonRegistration(client, 'member-1')).resolves.toBe(false);

    tx.seasonParticipantProfileHistory.findFirst.mockClear();
    tx.seasonParticipant.findMany.mockResolvedValue([]);
    await expect(hasSeasonRegistration(client, 'member-1')).resolves.toBe(false);
    expect(tx.seasonParticipantProfileHistory.findFirst).not.toHaveBeenCalled();
  });
});
