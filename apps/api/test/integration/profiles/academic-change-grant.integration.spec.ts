import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CurrentUserService } from '#user/profiles/current-user/current-user.service.js';
import { currentUserErrors } from '#user/profiles/errors/current-user.errors.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { authContext } from '#api-test/integration/_support/fixtures/auth-context.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

const MEMBER = 'user-a';
const COLLEGE = 'CHUNCHEON_ARTS_ENGINEERING';
const OTHER_COLLEGE = 'CHUNCHEON_NURSING';
const BIRTH_YEAR = 2002;

/**
 * How a member uses the chance an operator opened (docs/policies/profile-model.md PM-R51·PM-R52). Opening it, and its
 * refusals, are in apps/backoffice-api/test/integration/user-academic-grant.integration.spec.ts.
 */
describe('academic change grant, member side', () => {
  let prisma: PrismaService;
  let service: CurrentUserService;
  let academicYear: number;
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  const change = (next: { collegeCode?: string; birthYear?: number }) =>
    service.updateCurrentUser(authContext(MEMBER), {
      academicIdentity: { collegeCode: COLLEGE, birthYear: BIRTH_YEAR, ...next },
    } as never);
  const allowance = () =>
    prisma.userAcademicIdentityChangeAllowance.findUnique({
      where: { userId: MEMBER },
      select: {
        academicYear: true,
        collegeChangeRemaining: true,
        birthYearCorrectionRemaining: true,
      },
    });
  const setAllowance = (data: {
    academicYear?: number;
    collegeChangeRemaining?: number;
    birthYearCorrectionRemaining?: number;
  }) => prisma.userAcademicIdentityChangeAllowance.update({ where: { userId: MEMBER }, data });
  const identity = () =>
    prisma.userAcademicIdentity.findUniqueOrThrow({
      where: { userId: MEMBER },
      select: { collegeCode: true, birthYear: true },
    });
  const lockedBirthYear = {
    response: currentUserErrors.academicBirthYearLockedAfterRegistration().getResponse(),
  };
  const usedCollegeChange = {
    response: currentUserErrors.academicCollegeChangeAllowanceExhausted().getResponse(),
  };

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('academic_change_grant');
    cleanupDb = sandbox.cleanup;
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    service = app.get(CurrentUserService);
  });

  afterAll(async () => {
    await closeApp?.();
    await cleanupDb?.();
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    await seedRegisteredAssignedParticipant(prisma, {
      userId: MEMBER,
      participantId: 'participant-a',
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
    });
    // The member registered once, and the registration lock of the season does not hold now.
    await prisma.seasonParticipant.update({
      where: { id: 'participant-a' },
      data: {
        dormitoryId: null,
        dormitorySelectionState: 'NOT_SELECTED',
        participantStatus: 'DRAFT',
        activatedAt: null,
      },
    });
    await prisma.collegeMaster.create({
      data: { code: OTHER_COLLEGE, campusCode: 'CHUNCHEON', nameKo: '간호대학', sortOrder: 2 },
    });
    ({ academicYear } = await prisma.season.findUniqueOrThrow({
      where: { id: 'season-integration' },
      select: { academicYear: true },
    }));
    await setAllowance({ academicYear });
  });

  it('첫 시즌 등록 전 회원은 기회 행 없이 출생 연도를 여러 번 고치고 기회 행이 생기지 않는다', async () => {
    await prisma.seasonParticipantProfileHistory.deleteMany({
      where: { participantId: 'participant-a' },
    });
    await prisma.userAcademicIdentityChangeAllowance.delete({ where: { userId: MEMBER } });

    await change({ birthYear: 2001 });
    await change({ birthYear: 2000 });

    expect(await identity()).toEqual({ collegeCode: COLLEGE, birthYear: 2000 });
    expect(await allowance()).toBeNull();
  });

  it('열린 단과대 기회로 한 번 바꾸고 다음 변경은 거절한다', async () => {
    await setAllowance({ collegeChangeRemaining: 0 });
    await expect(change({ collegeCode: OTHER_COLLEGE })).rejects.toMatchObject(usedCollegeChange);
    await prisma.userAcademicIdentityChangeAllowance.update({
      where: { userId: MEMBER },
      data: { collegeChangeRemaining: 1, resetReason: 'OPERATOR_GRANT' },
    });

    await change({ collegeCode: OTHER_COLLEGE });

    expect(await identity()).toEqual({ collegeCode: OTHER_COLLEGE, birthYear: BIRTH_YEAR });
    await expect(change({ collegeCode: COLLEGE })).rejects.toMatchObject(usedCollegeChange);
  });

  it('열린 정정 기회로 출생 연도를 한 번 고치고, 다음은 잠금 오류이며 지난 시즌 이력은 그대로다', async () => {
    await expect(change({ birthYear: 2001 })).rejects.toMatchObject(lockedBirthYear);
    await setAllowance({ birthYearCorrectionRemaining: 1 });

    const response = await change({ birthYear: 2001 });

    expect(response.mutation.academicIdentity).toEqual({
      attempted: true,
      changed: true,
      noOpReason: null,
    });
    expect(await allowance()).toEqual({
      academicYear,
      collegeChangeRemaining: 1,
      birthYearCorrectionRemaining: 0,
    });
    await expect(change({ birthYear: 2000 })).rejects.toMatchObject(lockedBirthYear);
    expect(await identity()).toEqual({ collegeCode: COLLEGE, birthYear: 2001 });
    expect(
      await prisma.seasonParticipantProfileHistory.findMany({
        where: { participantId: 'participant-a' },
        select: { birthYear: true },
      }),
    ).toEqual([{ birthYear: BIRTH_YEAR }]);
    expect(
      await prisma.userAcademicIdentityChangeEvent.findMany({
        where: { userId: MEMBER },
        select: { source: true, reason: true, actorType: true, actorId: true },
      }),
    ).toEqual([
      { source: 'USER_SELF', reason: 'USER_CORRECTION', actorType: 'USER', actorId: MEMBER },
    ]);
  });

  it('겹친 두 정정 가운데 하나만 기회를 쓴다', async () => {
    await setAllowance({ birthYearCorrectionRemaining: 1 });

    const results = await Promise.allSettled([
      change({ birthYear: 2001 }),
      change({ birthYear: 2000 }),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: lockedBirthYear,
    });
    expect(await allowance()).toMatchObject({ birthYearCorrectionRemaining: 0 });
  });

  it('단과대와 함께 바꾸다 단과대가 거절되면 정정 기회가 남는다', async () => {
    await setAllowance({ collegeChangeRemaining: 0, birthYearCorrectionRemaining: 1 });

    await expect(change({ collegeCode: OTHER_COLLEGE, birthYear: 2001 })).rejects.toMatchObject(
      usedCollegeChange,
    );

    expect(await allowance()).toMatchObject({ birthYearCorrectionRemaining: 1 });
    expect(await identity()).toEqual({ collegeCode: COLLEGE, birthYear: BIRTH_YEAR });
  });

  it('시즌 등록 잠금 중에는 기회가 있어도 거절하고 기회가 남는다', async () => {
    const now = await prisma.getDatabaseNow();
    await prisma.seasonParticipant.update({
      where: { id: 'participant-a' },
      data: {
        dormitoryId: 'dasan',
        dormitorySelectionState: 'ASSIGNED',
        participantStatus: 'ACTIVE',
        activatedAt: now,
      },
    });
    await setAllowance({ birthYearCorrectionRemaining: 1 });
    const locked = {
      response: currentUserErrors.academicIdentityLockedByRegistration().getResponse(),
    };

    await expect(change({ birthYear: 2001 })).rejects.toMatchObject(locked);
    await expect(change({ collegeCode: OTHER_COLLEGE })).rejects.toMatchObject(locked);

    expect(await allowance()).toEqual({
      academicYear,
      collegeChangeRemaining: 1,
      birthYearCorrectionRemaining: 1,
    });
  });

  it('학년도가 바뀌어 단과대 기회가 새로 와도 정정 기회는 그대로다', async () => {
    await setAllowance({
      academicYear: academicYear - 1,
      collegeChangeRemaining: 0,
      birthYearCorrectionRemaining: 1,
    });

    await change({ collegeCode: OTHER_COLLEGE });

    expect(await allowance()).toEqual({
      academicYear,
      collegeChangeRemaining: 0,
      birthYearCorrectionRemaining: 1,
    });
  });

  it('남은 정정 기회는 0이나 1만 저장된다', async () => {
    for (const birthYearCorrectionRemaining of [-1, 2]) {
      await expect(setAllowance({ birthYearCorrectionRemaining })).rejects.toThrow(
        /birthYearCorrection_check/u,
      );
    }
  });
});
