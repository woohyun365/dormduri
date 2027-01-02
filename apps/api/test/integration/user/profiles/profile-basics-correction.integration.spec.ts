import type { CorrectProfileBasicsRequest } from '@repo/account-contract';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CurrentUserProfileBasicsService } from '#user/profiles/current-user/current-user-profile-basics.service.js';
import { currentUserErrors } from '#user/profiles/errors/current-user.errors.js';
import { SeasonParticipantsService } from '#matching/season-participants/application/season-participants.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { formatKstDate, subtractDays } from '#platform/time/kst-date.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { authContext } from '#api-test/integration/_support/fixtures/auth-context.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';

const MEMBER = 'user-a';
const PARTICIPANT = 'participant-a';
const PAST_PARTICIPANT = 'participant-past';
const COLLEGE = 'CHUNCHEON_ARTS_ENGINEERING';
const OTHER_COLLEGE = 'CHUNCHEON_NURSING';
const SAMCHEOK_COLLEGE = 'SAMCHEOK_ENGINEERING';
const TO_SAMCHEOK = { campus: 'SAMCHEOK', collegeCode: SAMCHEOK_COLLEGE } as const;

/**
 * How a member corrects the campus or the gender with the chance an operator opened (docs/policies/profile-model.md
 * PM-R171, PM-R172). Opening it is in apps/backoffice-api/test/integration/user-academic-grant.integration.spec.ts.
 */
describe('profile basics correction, member side', () => {
  let prisma: PrismaService;
  let service: CurrentUserProfileBasicsService;
  let participants: SeasonParticipantsService;
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  const correct = (correction: CorrectProfileBasicsRequest) =>
    service.correct(authContext(MEMBER), correction);
  const editState = () => service.readEditState(authContext(MEMBER));
  const openChances = () =>
    prisma.userProfileBasics.update({
      where: { userId: MEMBER },
      data: { campusCorrectionRemaining: 1, genderCorrectionRemaining: 1 },
    });
  const basics = () =>
    prisma.userProfileBasics.findUniqueOrThrow({
      where: { userId: MEMBER },
      select: {
        campus: true,
        gender: true,
        campusCorrectionRemaining: true,
        genderCorrectionRemaining: true,
      },
    });
  const participation = (id: string) =>
    prisma.seasonParticipant.findUniqueOrThrow({
      where: { id },
      select: {
        genderSnapshot: true,
        campusCodeSnapshot: true,
        dormitoryId: true,
        dormitorySelectionState: true,
      },
    });
  const changes = () =>
    prisma.accountChangeEvent.findMany({
      where: { userId: MEMBER },
      select: { type: true, actorType: true, actorUserId: true, reason: true, metadata: true },
    });
  const collegeChanges = () =>
    prisma.userAcademicIdentityChangeEvent.findMany({
      where: { userId: MEMBER },
      select: { previousCollegeCode: true, nextCollegeCode: true, reason: true },
    });
  const college = async () =>
    (await prisma.userAcademicIdentity.findUniqueOrThrow({ where: { userId: MEMBER } }))
      .collegeCode;
  const collegeChangesLeft = async () =>
    (
      await prisma.userAcademicIdentityChangeAllowance.findUniqueOrThrow({
        where: { userId: MEMBER },
      })
    ).collegeChangeRemaining;
  /** The member has the participation the season opened with and has not registered it. */
  const notRegistered = () =>
    prisma.seasonParticipant.update({
      where: { id: PARTICIPANT },
      data: {
        participationIntent: 'UNDECIDED',
        registeredAt: null,
        participantStatus: 'DRAFT',
        activatedAt: null,
      },
    });
  const needsGrant = {
    response: currentUserErrors.profileBasicsGrantRequired().getResponse(),
  };
  const lockedBySeason = {
    response: currentUserErrors.profileBasicsLockedByRegistration().getResponse(),
  };

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('profile_basics_correction');
    cleanupDb = sandbox.cleanup;
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    service = app.get(CurrentUserProfileBasicsService);
    participants = app.get(SeasonParticipantsService);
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
      participantId: PARTICIPANT,
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
    });
    await prisma.campusMaster.create({
      data: { code: 'SAMCHEOK', nameKo: '삼척캠퍼스', isOperated: false, sortOrder: 2 },
    });
    await prisma.collegeMaster.create({
      data: { code: SAMCHEOK_COLLEGE, campusCode: 'SAMCHEOK', nameKo: '공학대학', sortOrder: 1 },
    });
    const today = formatKstDate(await prisma.getDatabaseNow());
    const day = (ago: number) => new Date(`${subtractDays(today, ago)}T00:00:00.000Z`);
    await prisma.season.create({
      data: {
        id: 'season-past',
        campusCode: 'CHUNCHEON',
        academicYear: 2020,
        semester: 1,
        name: '2020-1',
        preparationStartDate: day(300),
        matchingStartDate: day(280),
        seasonEndDate: day(200),
      },
    });
    await prisma.seasonParticipant.create({
      data: {
        id: PAST_PARTICIPANT,
        seasonId: 'season-past',
        userId: MEMBER,
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        dormitoryId: 'dasan',
        dormitorySelectionState: 'ASSIGNED',
      },
    });
  });

  it('기회가 없으면 둘 다 고칠 수 없고 아무것도 바뀌지 않는다', async () => {
    await notRegistered();

    expect(await editState()).toEqual({
      campusBlock: 'OPERATOR_GRANT_REQUIRED',
      genderBlock: 'OPERATOR_GRANT_REQUIRED',
    });
    await expect(correct({ gender: 'F' })).rejects.toMatchObject(needsGrant);
    await expect(correct(TO_SAMCHEOK)).rejects.toMatchObject(needsGrant);

    expect(await basics()).toMatchObject({ campus: 'CHUNCHEON', gender: 'M' });
    expect(await college()).toBe(COLLEGE);
    expect(await changes()).toEqual([]);
  });

  it('성별을 한 번 고치고, 등록 전 참여만 새 성별로 맞추며 고른 건물을 비운다', async () => {
    await notRegistered();
    await openChances();
    expect(await editState()).toEqual({ campusBlock: null, genderBlock: null });

    const member = await correct({ gender: 'F' });

    expect(member.user.gender).toBe('F');
    expect(await basics()).toEqual({
      campus: 'CHUNCHEON',
      gender: 'F',
      campusCorrectionRemaining: 1,
      genderCorrectionRemaining: 0,
    });
    expect(await participation(PARTICIPANT)).toEqual({
      genderSnapshot: 'F',
      campusCodeSnapshot: 'CHUNCHEON',
      dormitoryId: null,
      dormitorySelectionState: 'NOT_SELECTED',
    });
    expect(await participation(PAST_PARTICIPANT)).toEqual({
      genderSnapshot: 'M',
      campusCodeSnapshot: 'CHUNCHEON',
      dormitoryId: 'dasan',
      dormitorySelectionState: 'ASSIGNED',
    });
    // The record says what was corrected and no value.
    expect(await changes()).toEqual([
      {
        type: 'GENDER_CORRECTED',
        actorType: 'USER',
        actorUserId: MEMBER,
        reason: null,
        metadata: null,
      },
    ]);
    expect(await editState()).toEqual({
      campusBlock: null,
      genderBlock: 'OPERATOR_GRANT_REQUIRED',
    });
    await expect(correct({ gender: 'M' })).rejects.toMatchObject(needsGrant);
  });

  it('정정하는 동안 옛 성별로 만들어진 등록 전 참여는 다음에 읽을 때 새 성별로 맞춘다', async () => {
    await notRegistered();
    await openChances();
    await prisma.seasonParticipant.delete({ where: { id: PARTICIPANT } });
    const now = await prisma.getDatabaseNow();
    const ensure = (gender: 'M' | 'F') =>
      participants.ensureCurrentSeasonParticipant(
        { id: MEMBER, emailVerifiedAt: now, campus: 'CHUNCHEON', gender },
        now,
      );

    await correct({ gender: 'F' });
    // A request that had read the member before the correction makes the participation after it.
    const made = await ensure('M');
    expect(made).toMatchObject({ genderSnapshot: 'M' });
    await prisma.seasonParticipant.update({
      where: { id: made!.id },
      data: { dormitoryId: 'dasan', dormitorySelectionState: 'SELECTED' },
    });

    const followed = { genderSnapshot: 'F', dormitoryId: null };
    expect(await ensure('F')).toMatchObject({ id: made!.id, ...followed });
    // A request still holding the gender before does not bring it back.
    expect(await ensure('M')).toMatchObject(followed);
    expect(await participation(made!.id)).toMatchObject(followed);
  });

  it('등록했던 참여는 다시 읽어도 등록한 때의 성별 그대로다', async () => {
    await prisma.userProfileBasics.update({ where: { userId: MEMBER }, data: { gender: 'F' } });
    const now = await prisma.getDatabaseNow();

    const read = await participants.ensureCurrentSeasonParticipant(
      { id: MEMBER, emailVerifiedAt: now, campus: 'CHUNCHEON', gender: 'F' },
      now,
    );

    expect(read).toMatchObject({ id: PARTICIPANT, genderSnapshot: 'M', dormitoryId: 'dasan' });
  });

  it('캠퍼스를 새 단과대와 함께 고치고 단과대 변경 횟수와 지난 참여는 그대로 둔다', async () => {
    await notRegistered();
    await openChances();

    const member = await correct(TO_SAMCHEOK);

    expect(member.user.campus).toBe('SAMCHEOK');
    expect(member.academicIdentity.collegeCode).toBe(SAMCHEOK_COLLEGE);
    expect(await basics()).toMatchObject({
      campusCorrectionRemaining: 0,
      genderCorrectionRemaining: 1,
    });
    expect(await collegeChangesLeft()).toBe(1);
    expect(await collegeChanges()).toEqual([
      {
        previousCollegeCode: COLLEGE,
        nextCollegeCode: SAMCHEOK_COLLEGE,
        reason: 'USER_CORRECTION',
      },
    ]);
    expect((await changes()).map(({ type }) => type)).toEqual(['CAMPUS_CORRECTED']);
    for (const id of [PARTICIPANT, PAST_PARTICIPANT]) {
      expect(await participation(id)).toMatchObject({ campusCodeSnapshot: 'CHUNCHEON' });
    }
  });

  it('답을 잃고 다시 보낸 캠퍼스 정정은 성공하고, 같은 캠퍼스의 다른 단과대는 거절한다', async () => {
    await notRegistered();
    // No chance, and one still open: neither is for another college of the campus the member has.
    const other = { campus: 'CHUNCHEON', collegeCode: OTHER_COLLEGE } as const;
    await expect(correct(other)).rejects.toMatchObject(needsGrant);
    await openChances();
    await expect(correct(other)).rejects.toMatchObject(needsGrant);
    expect(await basics()).toMatchObject({ campusCorrectionRemaining: 1 });
    expect(await college()).toBe(COLLEGE);

    const answers = await Promise.allSettled([correct(TO_SAMCHEOK), correct(TO_SAMCHEOK)]);
    expect(answers.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    await expect(correct(TO_SAMCHEOK)).resolves.toMatchObject({
      academicIdentity: { collegeCode: SAMCHEOK_COLLEGE },
    });
    expect((await changes()).map(({ type }) => type)).toEqual(['CAMPUS_CORRECTED']);
    expect(await collegeChanges()).toHaveLength(1);
  });

  it('고를 수 없는 단과대면 기회와 캠퍼스가 그대로 남는다', async () => {
    await notRegistered();
    await openChances();
    await prisma.collegeMaster.update({
      where: { code: SAMCHEOK_COLLEGE },
      data: { isActive: false },
    });

    // A closed college of the new campus, and an open one of the campus the member leaves.
    for (const collegeCode of [SAMCHEOK_COLLEGE, COLLEGE] as const) {
      await expect(correct({ ...TO_SAMCHEOK, collegeCode })).rejects.toMatchObject({
        response: currentUserErrors.academicCollegeUnavailable().getResponse(),
      });
    }

    expect(await basics()).toMatchObject({ campus: 'CHUNCHEON', campusCorrectionRemaining: 1 });
    expect(await changes()).toEqual([]);
  });

  it('시즌에 등록한 동안은 기회가 있어도 거절하고, 참여를 거두면 남은 기회로 고친다', async () => {
    // Without a chance the member is told to ask for one, whatever the season says.
    expect(await editState()).toEqual({
      campusBlock: 'OPERATOR_GRANT_REQUIRED',
      genderBlock: 'OPERATOR_GRANT_REQUIRED',
    });
    await openChances();

    expect(await editState()).toEqual({
      campusBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
      genderBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
    });
    await expect(correct({ gender: 'F' })).rejects.toMatchObject(lockedBySeason);
    await expect(correct(TO_SAMCHEOK)).rejects.toMatchObject(lockedBySeason);
    expect(await basics()).toEqual({
      campus: 'CHUNCHEON',
      gender: 'M',
      campusCorrectionRemaining: 1,
      genderCorrectionRemaining: 1,
    });

    const now = await prisma.getDatabaseNow();
    await prisma.seasonParticipant.update({
      where: { id: PARTICIPANT },
      data: {
        participationIntent: 'DECLINED',
        declinedAt: now,
        participantStatus: 'WITHDRAWN',
        withdrawnAt: now,
      },
    });
    await correct({ gender: 'F' });

    expect(await basics()).toMatchObject({ gender: 'F', genderCorrectionRemaining: 0 });
    // What was registered keeps the gender it was registered with.
    expect(await participation(PARTICIPANT)).toMatchObject({
      genderSnapshot: 'M',
      dormitoryId: 'dasan',
    });
  });

  it('겹친 두 요청은 기회를 한 번만 쓰고, 답을 잃고 다시 보낸 요청은 성공한다', async () => {
    await notRegistered();
    await openChances();

    const answers = await Promise.all([correct({ gender: 'F' }), correct({ gender: 'F' })]);

    expect(answers.map(({ user }) => user.gender)).toEqual(['F', 'F']);
    expect((await changes()).map(({ type }) => type)).toEqual(['GENDER_CORRECTED']);
    expect(await basics()).toMatchObject({ genderCorrectionRemaining: 0 });
  });

  it('탈퇴한 회원은 고칠 수 없고, 남은 기회는 0이나 1만 저장된다', async () => {
    for (const remaining of [-1, 2]) {
      await expect(
        prisma.userProfileBasics.update({
          where: { userId: MEMBER },
          data: { campusCorrectionRemaining: remaining },
        }),
      ).rejects.toThrow(/campusCorrection_check/u);
      await expect(
        prisma.userProfileBasics.update({
          where: { userId: MEMBER },
          data: { genderCorrectionRemaining: remaining },
        }),
      ).rejects.toThrow(/genderCorrection_check/u);
    }
    await prisma.userProfileBasics.delete({ where: { userId: MEMBER } });
    const deleted = { response: currentUserErrors.accountAlreadyDeleted().getResponse() };

    await expect(editState()).rejects.toMatchObject(deleted);
    await expect(correct({ gender: 'F' })).rejects.toMatchObject(deleted);
  });
});
