import { expect, type Page } from '@playwright/test';
import type { AuthE2eAccount } from './auth-accounts';
import { queryRunSchema } from './ops-database';

/** The seed member whose campus and gender every journey member copies (auth-accounts.ts). */
const SEASON_SOURCE_EMAIL = 'home-e2e-viewer@kangwon.ac.kr';

/**
 * Registers members in the season the seed member is active in, each with an introduction. A report is taken only between
 * two active participants of one season with the same campus and gender.
 */
export function joinSeason(members: readonly AuthE2eAccount[], intro: string): void {
  for (const { email, nickname } of members) {
    const joined = queryRunSchema(
      `WITH joined AS (
         INSERT INTO "SeasonParticipant"
           (id, "seasonId", "userId", "participationIntent", "registeredAt", "participantStatus",
            "campusCodeSnapshot", "genderSnapshot", "activatedAt", "updatedAt")
         SELECT gen_random_uuid()::text, source."seasonId", member.id, 'REGISTERED', NOW(), 'ACTIVE',
                source."campusCodeSnapshot", source."genderSnapshot", NOW(), NOW()
           FROM "UserAccount" member, "SeasonParticipant" source
           JOIN "UserAccount" seed ON seed.id = source."userId" AND seed."emailNormalized" = $2
          WHERE member."emailNormalized" = $1 AND source."participantStatus" IN ('ACTIVE', 'MATCHED')
          ORDER BY source."joinedAt" DESC LIMIT 1
         RETURNING id
       )
       INSERT INTO "SeasonParticipantProfile"
         ("participantId", "nicknameSnapshot", "nicknameNormalizedSnapshot", intro, "updatedAt")
       SELECT id, $3, lower($3), $4, NOW() FROM joined
       RETURNING "participantId"`,
      [email.toLowerCase(), SEASON_SOURCE_EMAIL, nickname, intro],
    );
    if (joined.length !== 1) throw new Error('the seed member is in no active season');
  }
}

export function memberId({ email }: AuthE2eAccount): string {
  const [member] = queryRunSchema<{ id: string }>(
    'SELECT id FROM "UserAccount" WHERE "emailNormalized" = $1',
    [email.toLowerCase()],
  );
  if (!member) throw new Error('no such member');
  return member.id;
}

/** Sends a report from inside the member's page, without the report sheet of the main pages. Returns its id. */
export async function sendReport(
  page: Page,
  report: { targetId: string; reason: 'SPAM_OR_AD'; detail: string },
): Promise<string> {
  const { status, body } = await page.evaluate(
    async (request) => {
      const response = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      });
      return {
        status: response.status,
        body: (await response.json()) as { report?: { id: string } },
      };
    },
    { ...report, targetType: 'PROFILE', falseReportDisclaimerAccepted: true },
  );
  expect(status, 'the service takes the report').toBe(201);
  return body.report!.id;
}

const done = (operator: Page, text: string) =>
  operator.getByRole('status').filter({ hasText: text });

async function openFromMenu(operator: Page, name: '신고' | '이의', address: string) {
  await operator.goto('/');
  await operator
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name, exact: true })
    .click();
  await operator
    .getByRole('region', { name: `${name} 목록` })
    .locator(`a[href="${address}"]`)
    .click();
}

/** Starts the review of a report and closes it with a warning. */
export async function warnOnReport(operator: Page, reportId: string): Promise<void> {
  await openFromMenu(operator, '신고', `/reports/${reportId}`);
  await operator.getByRole('button', { name: '검토 시작', exact: true }).click();
  await expect(done(operator, '검토를 시작했습니다.')).toBeVisible();
  const decision = operator.getByRole('form', { name: '신고 결정' });
  await decision.getByLabel('결과').selectOption({ label: '위반을 확인하고 조치' });
  await decision.getByLabel('위반 정도').selectOption({ label: '경미' });
  // The step the ladder suggests for a first minor violation, already chosen.
  await expect(decision.getByLabel('조치', { exact: true })).toHaveValue('WARNING');
  await decision.getByRole('button', { name: '결정하기', exact: true }).click();
  await expect(done(operator, '결정했습니다. 조치하고 두 회원에게 알렸습니다.')).toBeVisible();
}

/** Opens a member's record of measures. */
export async function openMeasures(operator: Page, id: string): Promise<void> {
  await operator.goto(`/users/${id}?purpose=SUPPORT_HANDLING`);
  await operator.getByRole('tab', { name: '제재 이력' }).click();
  await expect(operator.getByRole('button', { name: '신고 없이 조치하기' })).toBeVisible();
}

/** Stops the account of the member whose measures are open, without a report. */
export async function stopAccount(
  operator: Page,
  step: { severity: '중대' | '심각'; measure: '이용 정지' | '영구 정지' },
): Promise<void> {
  await operator.getByRole('button', { name: '신고 없이 조치하기' }).click();
  const drawer = operator.getByRole('dialog', { name: '신고 없이 조치하기' });
  await drawer.getByLabel('사유 분류').selectOption({ label: '스팸·광고' });
  await drawer.getByLabel('위반 정도').selectOption({ label: step.severity });
  const measure = drawer.getByLabel('조치', { exact: true });
  const suggested = await measure.locator('option:checked').textContent();
  if (!suggested?.startsWith(step.measure)) {
    await measure.selectOption({ label: step.measure });
    await drawer.getByLabel('제안과 다르게 정한 이유(필수)').fill('여정 확인');
  }
  await drawer.getByLabel('근거(필수)').fill('여정 확인');
  await drawer.getByRole('button', { name: '조치하기', exact: true }).click();
  await expect(done(operator, '조치했습니다.')).toBeVisible();
}

/** Ends an appeal: the measure stays, or it is taken back. */
export async function decideAppeal(
  operator: Page,
  appealId: string,
  decision: 'UPHELD' | 'REVOKED',
  answer: string,
): Promise<void> {
  await openFromMenu(operator, '이의', `/appeals/${appealId}`);
  const form = operator.getByRole('form', { name: '이의 결정' });
  await form.getByLabel('결과').selectOption(decision);
  if (decision === 'REVOKED') await form.getByLabel('철회하는 이유(필수)').fill('여정 확인');
  await form.getByLabel('회원에게 보낼 답변(필수)').fill(answer);
  await form.getByRole('button', { name: '결정하기', exact: true }).click();
  const word = decision === 'REVOKED' ? '철회' : '유지';
  await operator
    .getByRole('alertdialog', { name: `${word}로 결정하기` })
    .getByRole('button', { name: `${word}로 결정`, exact: true })
    .click();
  await expect(done(operator, `${word}로 결정하고 이의를 끝냈습니다.`)).toBeVisible();
}
