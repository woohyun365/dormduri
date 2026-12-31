import { setTimeout } from 'node:timers/promises';
import { inspect } from 'node:util';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_RESTRICTED_SESSION_ACCEPTED,
  AUTH_RESTRICTED_SESSION_HEADER,
} from '@repo/account-contract';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import {
  judgeWithdrawalRequest,
  moveOpenSupportTickets,
  readOpenSupportTickets,
} from '@repo/support-data-access';
import { AppLoggerService } from '#platform/observability/logging/app-logger.service.js';
import authConfig from '#user/auth/config/auth.config.js';
import { AccountDeletionService } from '#user/account-lifecycle/account-deletion/account-deletion.service.js';
import { WithdrawalRequestRegistry } from '#user/account-lifecycle/ports/withdrawal-request.port.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

// The withdrawal a suspended or banned member asks the operators for and takes back until one of them runs it
// (incident-enforcement.md IE-R8). The backoffice API runs it, so `runAsOperator` repeats its transaction here with the
// functions both APIs share; its own cases are in sanctions.integration.spec.ts of apps/backoffice-api.
const PASSWORD = 'Pass1234';
const WRONG_PASSWORD = 'Wrong-Pass-9871';
const PATH = '/api/users/me/withdrawal-request';
const REQUESTS = {
  category: 'PRIVACY_REQUEST',
  relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
} as const;

interface Member {
  id: string;
  token: string;
}

describe('withdrawal request of a restricted member', () => {
  const fixture = useAccountLifecycleIntegrationFixture('withdrawal_request');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function member(id: string, status: 'ACTIVE' | 'SUSPENDED' | 'BANNED' = 'SUSPENDED') {
    const email = `${id}@kangwon.ac.kr`;
    await fixture.seedVerifiedUser({ userId: id, email, nickname: id });
    const token = await fixture.issueAccessToken(id, email);
    await fixture.adminPrisma.userAccount.update({ where: { id }, data: { status } });
    return { id, token };
  }

  function post(path: string, { token }: Member) {
    return request(fixture.httpServer)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED);
  }

  const ask = (who: Member, password = PASSWORD) => post(PATH, who).send({ password });
  const cancel = (who: Member) => post(`${PATH}/cancel`, who);

  const passwordLimit = () =>
    fixture.app.get<{ authChangePasswordLimit: number }>(authConfig.KEY, { strict: false })
      .authChangePasswordLimit;

  function tickets(requesterUserId: string) {
    return fixture.adminPrisma.supportTicket.findMany({
      where: { requesterUserId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        category: true,
        relatedEntityId: true,
        subject: true,
        status: true,
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { senderType: true, senderUserId: true, body: true },
        },
      },
    });
  }

  /** What the backoffice API does when an operator runs the withdrawal of an inquiry; false when it is refused. */
  function runAsOperator(targetUserId: string): Promise<boolean> {
    return fixture.adminPrisma.$transaction(
      async (tx) => {
        const open = await readOpenSupportTickets(tx, {
          requesterUserId: targetUserId,
          ...REQUESTS,
        });
        const waiting = await tx.safetyRetentionRequest.count({
          where: { kind: 'ACCOUNT_DELETION', targetUserId, skippedAt: null },
        });
        const verdict = judgeWithdrawalRequest({
          asked: open.length > 0,
          movedSinceRead: false,
          run: waiting > 0 ? 'WAITING' : 'NONE',
        });
        if (verdict !== 'ALLOWED') return false;
        const requestedAt = await moveOpenSupportTickets(tx, open, new Date());
        await tx.safetyRetentionRequest.create({
          data: {
            kind: 'ACCOUNT_DELETION',
            targetUserId,
            requestedAt,
            operatorAuditEventId: `audit-${targetUserId}`,
          },
        });
        return true;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  function waitingRuns(targetUserId: string) {
    return fixture.adminPrisma.safetyRetentionRequest.count({
      where: { kind: 'ACCOUNT_DELETION', targetUserId, skippedAt: null },
    });
  }

  describe('요청', () => {
    it.each(['SUSPENDED', 'BANNED'] as const)(
      '비밀번호가 맞으면 %s 회원의 요청을 서버가 쓴 글로 문의에 남긴다',
      async (status) => {
        const who = await member(`asks-${status.toLowerCase()}`, status);

        const response = await ask(who).expect(201);
        const { ticketId } = response.body as { ticketId: string };

        expect(await tickets(who.id)).toEqual([
          {
            id: ticketId,
            ...REQUESTS,
            subject: '탈퇴 요청',
            status: 'OPEN',
            messages: [
              {
                senderType: 'USER',
                senderUserId: who.id,
                body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
              },
            ],
          },
        ]);
      },
    );

    it('비밀번호가 틀리거나 없으면 요청을 남기지 않는다', async () => {
      const who = await member('wrong-password');

      expect((await ask(who, WRONG_PASSWORD).expect(400)).body).toMatchObject({
        code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
      });
      await post(PATH, who).send({}).expect(400);

      expect(await tickets(who.id)).toEqual([]);
    });

    it('이용이 제한되지 않은 회원의 요청은 받지 않는다', async () => {
      const who = await member('not-restricted', 'ACTIVE');

      expect((await ask(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_NOT_RESTRICTED',
      });
      expect(await tickets(who.id)).toEqual([]);
    });

    it('비밀번호 확인이 제한되면 맞는 비밀번호도 받지 않고 다른 회원은 그대로 요청한다', async () => {
      const [who, other] = [await member('limited'), await member('not-limited')];
      for (let attempt = 0; attempt < passwordLimit(); attempt += 1) {
        await ask(who, WRONG_PASSWORD).expect(400);
      }

      const response = await ask(who).expect(429);
      const body = response.body as { retryAfterSeconds: number };
      expect(body).toMatchObject({ code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED' });
      expect(body.retryAfterSeconds).toBeGreaterThan(0);
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
      expect(await tickets(who.id)).toEqual([]);
      await ask(other).expect(201);
    });

    it('본인 탈퇴의 비밀번호 확인과 함께 센다', async () => {
      const who = await member('shared-limit', 'ACTIVE');
      const withdraw = (password: string) => post('/api/users/me/delete', who).send({ password });
      for (let attempt = 0; attempt < passwordLimit(); attempt += 1) {
        await withdraw(WRONG_PASSWORD).expect(400);
      }

      expect((await withdraw(PASSWORD).expect(429)).body).toMatchObject({
        code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED',
      });
      await fixture.adminPrisma.userAccount.update({
        where: { id: who.id },
        data: { status: 'SUSPENDED' },
      });
      await ask(who).expect(429);
      expect(
        await fixture.adminPrisma.userAccount.findUniqueOrThrow({
          where: { id: who.id },
          select: { deletedAt: true },
        }),
      ).toEqual({ deletedAt: null });
    });

    it('문의 빈도 한도를 다른 문의와 함께 센다', async () => {
      const who = await member('many-inquiries');
      const statuses: number[] = [];
      let last: unknown;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await ask(who);
        statuses.push(response.status);
        last = response.body;
      }

      expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
      expect(last).toMatchObject({ code: 'SUPPORT_TICKET_RATE_LIMITED' });
    });

    it('일반 문의로는 탈퇴 요청을 만들 수 없다', async () => {
      const who = await member('plain-inquiry');

      for (const category of ['PRIVACY_REQUEST', 'ACCOUNT']) {
        await post('/api/support/tickets', who)
          .send({
            category,
            relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
            subject: '탈퇴 요청',
            body: '비밀번호 없이 보낸 요청',
            emailReplyConsent: false,
          })
          .expect(400);
      }
      expect(await tickets(who.id)).toEqual([]);
    });

    it('받은 비밀번호를 응답, log, DB 어디에도 남기지 않는다', async () => {
      const who = await member('no-trace');
      // What the service hands to the log, before the log redacts it.
      const write = vi.spyOn(fixture.app.get(AppLoggerService), 'write');

      const responses = [
        await ask(who, WRONG_PASSWORD),
        await post(PATH, who).send({ password: PASSWORD, note: PASSWORD }),
        await post(PATH, who).send({ password: [WRONG_PASSWORD] }),
        await ask(who),
      ];
      const logged = inspect(write.mock.calls, { depth: null, maxStringLength: null });

      expect(responses.map(({ status }) => status)).toEqual([400, 400, 400, 201]);
      // The requests were logged, so an empty log does not pass for a clean one.
      expect(logged).toContain(PATH);
      const tables = await fixture.adminPrisma.$queryRaw<{ name: string }[]>`
        SELECT quote_ident(table_name) AS name FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`;
      expect(tables.map(({ name }) => name)).toContain('"SupportTicketMessage"');
      for (const password of [PASSWORD, WRONG_PASSWORD]) {
        expect(responses.map(({ text }) => text).join('')).not.toContain(password);
        expect(logged).not.toContain(password);
        for (const { name } of tables) {
          const rows = await fixture.adminPrisma.$queryRawUnsafe<{ found: bigint }[]>(
            `SELECT count(*) AS found FROM ${name} AS t WHERE position($1 in to_jsonb(t)::text) > 0`,
            password,
          );
          expect(Number(rows[0]!.found), name).toBe(0);
        }
      }
    });
  });

  describe('철회', () => {
    it('열린 요청을 모두 회원의 글로 닫고 다른 문의와 알림은 그대로 둔다', async () => {
      const who = await member('cancels');
      await ask(who).expect(201);
      await ask(who).expect(201);
      await post('/api/support/tickets', who)
        .send({
          category: 'PRIVACY_REQUEST',
          subject: '열람 요청',
          body: '내 정보를 보고 싶습니다.',
          emailReplyConsent: false,
        })
        .expect(201);
      const notified = await fixture.adminPrisma.userNotification.count();

      expect((await cancel(who).expect(200)).body).toEqual({ cancelled: true });

      const [first, second, other] = await tickets(who.id);
      for (const ticket of [first!, second!]) {
        expect(ticket.status).toBe('CLOSED');
        expect(ticket.messages.at(-1)).toEqual({
          senderType: 'USER',
          senderUserId: who.id,
          body: '탈퇴 요청을 철회합니다.',
        });
      }
      expect(other!.status).toBe('OPEN');
      expect(other!.messages).toHaveLength(1);
      expect(await fixture.adminPrisma.userNotification.count()).toBe(notified);
      expect(
        await fixture.adminPrisma.userAccount.findUniqueOrThrow({
          where: { id: who.id },
          select: { status: true, deletedAt: true },
        }),
      ).toEqual({ status: 'SUSPENDED', deletedAt: null });
    });

    it('철회한 요청으로는 탈퇴를 실행할 수 없고, 다시 요청하면 실행할 수 있다', async () => {
      const who = await member('cancel-then-run');
      await ask(who).expect(201);
      await cancel(who).expect(200);

      await expect(runAsOperator(who.id)).resolves.toBe(false);
      expect(await waitingRuns(who.id)).toBe(0);

      await ask(who).expect(201);
      await expect(runAsOperator(who.id)).resolves.toBe(true);
    });

    it('실행한 뒤에는 철회할 수 없고 문의는 열린 채 남는다', async () => {
      const who = await member('run-then-cancel');
      await ask(who).expect(201);
      await expect(runAsOperator(who.id)).resolves.toBe(true);

      expect((await cancel(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_ALREADY_RUN',
      });
      const [ticket] = await tickets(who.id);
      expect(ticket).toMatchObject({ status: 'OPEN' });
      expect(ticket!.messages).toHaveLength(1);
    });

    it('실행하지 못하고 건너뛴 기록만 있으면 철회할 수 있다', async () => {
      const who = await member('skipped-run');
      await ask(who).expect(201);
      await runAsOperator(who.id);
      await fixture.adminPrisma.safetyRetentionRequest.updateMany({
        where: { targetUserId: who.id },
        data: {
          skippedAt: new Date(),
          skipReason: 'ACTIVE_MATCH',
          seasonEndDate: new Date('2027-01-31'),
        },
      });

      await cancel(who).expect(200);
      expect(await tickets(who.id)).toMatchObject([{ status: 'CLOSED' }]);
    });

    it('요청이 없거나 이미 철회했거나 남의 요청뿐이면 철회할 것이 없다', async () => {
      const [who, other] = [await member('nothing-asked'), await member('asks-alone')];
      await ask(other).expect(201);
      expect((await cancel(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_NOT_REQUESTED',
      });

      await cancel(other).expect(200);
      await cancel(other).expect(409);
      expect((await tickets(other.id))[0]!.messages).toHaveLength(2);
    });

    /** Does `between` once, after the cancel read the requests and the runs and before it closes the requests. */
    function beforeClose(between: () => Promise<unknown>) {
      const requests = fixture.app.get(WithdrawalRequestRegistry, { strict: false });
      const close = requests.close.bind(requests);
      return vi.spyOn(requests, 'close').mockImplementationOnce(async (...input) => {
        await between();
        return close(...input);
      });
    }

    /** Does `between` once, after the first of the cancel's two reads (the requests and the runs), whichever that is. */
    function betweenReads(between: () => Promise<unknown>) {
      const requests = fixture.app.get(WithdrawalRequestRegistry, { strict: false });
      const deletion = fixture.app.get(AccountDeletionService, { strict: false });
      const readOpen = requests.readOpen.bind(requests);
      const readRun = deletion.readWithdrawalRun.bind(deletion);
      const waiting = [between];
      vi.spyOn(requests, 'readOpen').mockImplementation(async (userId) => {
        const open = await readOpen(userId);
        await waiting.pop()?.();
        return open;
      });
      return vi.spyOn(deletion, 'readWithdrawalRun').mockImplementation(async (userId) => {
        const run = await readRun(userId);
        await waiting.pop()?.();
        return run;
      });
    }

    it('철회가 문의를 읽고 실행 기록을 읽기 전에 실행이 끝나면 철회가 진다', async () => {
      const who = await member('run-between-reads');
      await ask(who).expect(201);
      const read = betweenReads(() => runAsOperator(who.id));

      expect((await cancel(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_ALREADY_RUN',
      });
      expect(read).toHaveBeenCalledTimes(1);
      expect(await tickets(who.id)).toMatchObject([{ status: 'OPEN' }]);
      expect(await waitingRuns(who.id)).toBe(1);
    });

    it('두 읽기 사이에 실행과 계정 탈퇴까지 끝나면 철회가 진다', async () => {
      const who = await member('withdrawn-between-reads');
      await ask(who).expect(201);
      const read = betweenReads(async () => {
        await runAsOperator(who.id);
        await fixture.retentionSweepScheduler.runSweep(new Date());
        // The run is gone with the withdrawal, so only the account tells of it.
        expect(await waitingRuns(who.id)).toBe(0);
      });

      expect((await cancel(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_ALREADY_RUN',
      });
      expect(read).toHaveBeenCalledTimes(1);
      const { deletedAt } = await fixture.adminPrisma.userAccount.findUniqueOrThrow({
        where: { id: who.id },
        select: { deletedAt: true },
      });
      expect(deletedAt).not.toBeNull();
    });

    it('철회가 읽은 뒤에 실행이 끝나면 철회가 진다', async () => {
      const who = await member('run-between');
      await ask(who).expect(201);
      const close = beforeClose(() => runAsOperator(who.id));

      expect((await cancel(who).expect(409)).body).toMatchObject({
        code: 'ACCOUNT_WITHDRAWAL_ALREADY_RUN',
      });
      expect(close).toHaveBeenCalledTimes(1);
      expect(await tickets(who.id)).toMatchObject([{ status: 'OPEN' }]);
      expect(await waitingRuns(who.id)).toBe(1);
    });

    it('철회가 읽은 뒤에 새 글이 붙으면 다시 읽고 닫는다', async () => {
      const who = await member('message-between');
      const { ticketId } = (await ask(who).expect(201)).body as { ticketId: string };
      const close = beforeClose(() =>
        post(`/api/support/tickets/${ticketId}/messages`, who)
          .send({ body: '하나 더 적습니다.' })
          .expect(201),
      );

      await cancel(who).expect(200);

      expect(close).toHaveBeenCalledTimes(2);
      const [ticket] = await tickets(who.id);
      expect(ticket!.status).toBe('CLOSED');
      expect(ticket!.messages.map(({ body }) => body).slice(1)).toEqual([
        '하나 더 적습니다.',
        '탈퇴 요청을 철회합니다.',
      ]);
    });

    it('여러 요청 가운데 하나만 바뀌어도 나머지를 먼저 닫아 두지 않는다', async () => {
      const who = await member('one-of-two-moved');
      await ask(who).expect(201);
      await ask(who).expect(201);
      const requests = fixture.app.get(WithdrawalRequestRegistry, { strict: false });
      const open = await requests.readOpen(who.id);
      await fixture.adminPrisma.supportTicket.update({
        where: { id: open[1]!.id },
        data: { statusChangedAt: new Date(open[1]!.statusChangedAt.getTime() + 1) },
      });

      await expect(requests.close(who.id, open)).resolves.toBe(false);

      const left = await tickets(who.id);
      expect(left.map(({ status }) => status)).toEqual(['OPEN', 'OPEN']);
      expect(left.map(({ messages }) => messages.length)).toEqual([1, 1]);
    });

    it('철회와 실행이 같은 때 오면 하나만 된다', async () => {
      for (let round = 0; round < 8; round += 1) {
        const who = await member(`race-${round}`);
        await ask(who).expect(201);

        const [cancelled, ran] = await Promise.all([
          cancel(who).then(({ status }) => status === 200),
          // Later rounds start the run later, so each side has rounds it can win. A run that fails to serialize is one
          // the operator is told to look at again.
          setTimeout(round * 2)
            .then(() => runAsOperator(who.id))
            .catch(() => false),
        ]);

        expect([cancelled, ran].filter(Boolean), `round ${round}`).toHaveLength(1);
        expect(await waitingRuns(who.id)).toBe(ran ? 1 : 0);
        expect(await tickets(who.id)).toMatchObject([{ status: ran ? 'OPEN' : 'CLOSED' }]);
      }
    });
  });
});
