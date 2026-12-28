import { createHash } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AUTH_RESTRICTED_SESSION_HEADER } from '@repo/account-contract';
import { AuthActorContextResolver } from '#user/auth/application/auth-actor-context.resolver.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp, type SignedIn } from './session-http.fixture.js';

type RenewalAnswer = {
  success: boolean;
  code?: string;
  accessToken: string;
  renewalToken: string;
};

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

// The answer of a session renewal can get lost on its way. The token it replaced gets the same answer again until the new
// tokens are used, and is judged as an old token from then on (AU-R45, AU-R55, AU-R85). Coverage: concurrency-race,
// db-time-boundary, security-boundary.
describe('연결이 끊긴 회원의 로그인 유지', () => {
  const suite = useIntegrationTestSuite('session_renewal_recovery');
  const auth = createAuthHttpBoundary(suite);
  const http = createSessionHttp(suite);
  const email = 'renewal-recovery@kangwon.ac.kr';
  let member: SignedIn;

  const renew = async (renewalToken: string) =>
    (await http.renew(renewalToken).expect(200)).body as RenewalAnswer;

  const row = () => suite.prisma.authSession.findUniqueOrThrow({ where: { id: member.sessionId } });

  /** The grace of the replaced token is over. */
  const graceOver = async () => {
    const databaseNow = await suite.prisma.getDatabaseNow();
    await suite.prisma.authSession.updateMany({
      where: { id: member.sessionId, previousRefreshTokenHash: { not: null } },
      data: { previousRefreshTokenValidUntil: databaseNow },
    });
  };

  /** A call that needs a sign-in, as every page of a member makes. */
  const use = (accessToken: string) => http.listSessions(accessToken);

  const restrict = (state: string) =>
    auth.adminQuery(`UPDATE "UserAccount" SET "status" = ${state} WHERE "emailNormalized" = $1`, [
      email,
    ]);

  beforeEach(async () => {
    auth.resetThrottles();
    await http.createAccount(email);
    member = await http.signIn(email, { rememberMe: true });
  });

  describe('갱신 결과를 받지 못했을 때', () => {
    it('다시 로그인하지 않고 이어서 쓴다', async () => {
      const lost = await renew(member.renewalToken);
      // The BFF asks who the renewed login is before it answers the browser, so this says nothing about the browser.
      expect(await http.sessionState(lost.accessToken)).toBe('authenticated');
      await graceOver();

      const again = await renew(member.renewalToken);

      expect(again).toEqual(lost);
      await use(again.accessToken).expect(200);
      expect((await row()).revokedAt).toBeNull();
    });

    it('오래 지난 뒤에 이어도 접속 시간을 새로 받는다', async () => {
      const lost = await renew(member.renewalToken);
      await graceOver();
      await suite.prisma.authSession.update({
        where: { id: member.sessionId },
        data: { sessionTokenExpiresAt: await suite.prisma.getDatabaseNow() },
      });
      expect(await http.sessionState(lost.accessToken)).toBe('ACCESS_EXPIRED');

      const again = await renew(member.renewalToken);

      await use(again.accessToken).expect(200);
    });

    it('로그인 유지 기간이 끝났으면 이어지지 않는다', async () => {
      await renew(member.renewalToken);
      await suite.prisma.authSession.update({
        where: { id: member.sessionId },
        data: { expiresAt: await suite.prisma.getDatabaseNow() },
      });

      expect(await renew(member.renewalToken)).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REQUIRED',
      });
    });

    it('로그아웃하면 그 로그인으로는 다시 이어지지 않는다', async () => {
      await renew(member.renewalToken);

      await http.logout(member.accessToken, member.renewalToken).expect(200);

      expect((await row()).revokedAt).toBeInstanceOf(Date);
      expect(await renew(member.renewalToken)).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REQUIRED',
      });
    });
  });

  describe('여러 탭이 함께 확인할 때', () => {
    it('어느 답이 늦게 와도 로그인이 이어진다', async () => {
      const first = await renew(member.renewalToken);
      const second = await renew(member.renewalToken);
      expect(second).toEqual(first);

      await use(second.accessToken).expect(200);
      await use(first.accessToken).expect(200);
      expect(await renew(first.renewalToken)).toMatchObject({ success: true });
    });

    it('앞 접속 정보로 온 요청은 새 로그인 정보가 쓰인 것으로 세지 않는다', async () => {
      const lost = await renew(member.renewalToken);

      await suite.app.get(AuthActorContextResolver).confirmRenewal(member.accessToken);

      expect(await renew(member.renewalToken)).toEqual(lost);
    });

    it('새 로그인 정보가 막 쓰인 뒤에 온 확인은 로그인을 끝내지 않는다', async () => {
      const renewed = await renew(member.renewalToken);
      await graceOver();
      await use(renewed.accessToken).expect(200);

      expect(await renew(member.renewalToken)).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_STALE',
      });
      await use(renewed.accessToken).expect(200);
    });
  });

  describe('이미 바꾼 로그인 정보가 다시 쓰이면', () => {
    const expectReuse = async (token: string) => {
      expect(await renew(token)).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REUSED',
      });
      expect((await row()).revokedAt).toBeInstanceOf(Date);
    };

    it('새 정보로 요청한 뒤에는 로그인을 끝낸다', async () => {
      const renewed = await renew(member.renewalToken);
      await use(renewed.accessToken).expect(200);
      await graceOver();

      await expectReuse(member.renewalToken);
      expect(await http.sessionState(renewed.accessToken)).toBe('SESSION_REVOKED');
    });

    it('실시간 연결을 연 뒤에도 로그인을 끝낸다', async () => {
      const renewed = await renew(member.renewalToken);
      await request(http.server())
        .post('/api/realtime/tickets')
        .set('Authorization', `Bearer ${renewed.accessToken}`)
        .expect(201);
      await graceOver();

      await expectReuse(member.renewalToken);
    });

    it('새 정보로 다시 갱신한 뒤에는, 그 답이 아직 쓰이지 않았어도 로그인을 끝낸다', async () => {
      const renewed = await renew(member.renewalToken);
      await renew(renewed.renewalToken);

      await expectReuse(member.renewalToken);
    });
  });

  describe('이용 상태가 바뀐 회원', () => {
    it('정지된 회원은 정지를 아는 화면에서만 이어지고 로그인은 남는다', async () => {
      const lost = await renew(member.renewalToken);
      await graceOver();
      await restrict(`'SUSPENDED', "suspendedUntil" = now() + interval '3 days'`);

      expect(await renew(member.renewalToken)).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REQUIRED',
      });
      expect((await row()).revokedAt).toBeNull();
      const again = await http
        .renew(member.renewalToken)
        .set(AUTH_RESTRICTED_SESSION_HEADER, '1')
        .expect(200);
      expect(again.body).toEqual(lost);
      await use(lost.accessToken).set(AUTH_RESTRICTED_SESSION_HEADER, '1').expect(403);
    });

    it('그사이 다시 동의할 약관이 시행됐으면 이어질 때 바로 안다', async () => {
      const lost = await renew(member.renewalToken);
      expect((await row()).reconsentRequired).toBe(false);
      await graceOver();
      await auth.adminQuery(
        `INSERT INTO "LegalDocumentVersion" (
           "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
           "noticeClass", "consentRequired", "effectiveDate", "contentDigest", "publishedAt"
         ) VALUES (
           'recovery-terms', 'TERMS_OF_SERVICE', '2', '이용약관', '[]'::jsonb,
           '[{"type":"paragraph","text":"본문"}]'::jsonb, '변경 요약',
           'GENERAL', true, (now() - interval '2 days')::date, repeat('0', 64), now() - interval '50 days'
         )`,
        [],
      );

      expect(await renew(member.renewalToken)).toEqual(lost);

      expect((await row()).reconsentRequired).toBe(true);
      await use(lost.accessToken).expect(403);
    });
  });

  // While a release replaces the API, the one before it renews and judges sessions in the same database.
  describe('이전 API가 갱신한 로그인', () => {
    const olderApiRenews = async (replaced: string, next: { access: string; renewal: string }) => {
      const databaseNow = await suite.prisma.getDatabaseNow();
      await suite.prisma.authSession.update({
        where: { id: member.sessionId },
        data: {
          previousRefreshTokenHash: hashOf(replaced),
          previousRefreshTokenValidUntil: new Date(databaseNow.getTime() + 8_000),
          refreshTokenHash: hashOf(next.renewal),
          sessionTokenHash: hashOf(next.access),
          sessionTokenExpiresAt: new Date(databaseNow.getTime() + 900_000),
        },
      });
    };
    const next = () => ({
      access: `v1.${member.sessionId}.${'a'.repeat(43)}`,
      renewal: `v1.${member.sessionId}.${'r'.repeat(43)}`,
    });

    it.each(['처음 갱신', '새 API가 한 번 갱신한 뒤의 갱신'])(
      '%s은 앞 정보를 지금까지처럼 판정한다',
      async (turn) => {
        const replaced =
          turn === '처음 갱신'
            ? member.renewalToken
            : (await renew(member.renewalToken)).renewalToken;
        await olderApiRenews(replaced, next());

        expect(await renew(replaced)).toMatchObject({ code: 'AUTH_SESSION_RENEWAL_STALE' });
        await use(next().access).expect(200);
        expect(await renew(next().renewal)).toMatchObject({ success: true });
      },
    );

    it('새 API가 한 번 갱신한 뒤라도 오래된 앞 정보로는 이어지지 않는다', async () => {
      const { renewalToken } = await renew(member.renewalToken);
      await olderApiRenews(renewalToken, next());
      await graceOver();

      expect(await renew(renewalToken)).toMatchObject({ code: 'AUTH_SESSION_RENEWAL_REUSED' });
    });
  });

  it('DB에는 로그인 정보의 원문을 두지 않고, 다시 만드는 값은 처음 쓰일 때 지운다', async () => {
    const renewed = await renew(member.renewalToken);
    const secrets = [member.renewalToken, renewed.accessToken, renewed.renewalToken].map(
      (token) => token.split('.')[2]!,
    );
    const unused = await row();
    expect(unused.renewalSeed).toEqual(expect.any(String));
    for (const secret of secrets) expect(JSON.stringify(unused)).not.toContain(secret);

    await use(renewed.accessToken).expect(200);

    expect((await row()).renewalSeed).toBeNull();
  });
});
