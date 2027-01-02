import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { userAccountDisposalTask } from '#user/account-lifecycle/retention/user-account-disposal.task.js';
import { AuthRetentionDisposalTasks } from '#user/auth/operations/cleanup/auth-retention-disposal.tasks.js';
import { SAFETY_RECORD_DISPOSAL_TASKS } from '#safety/retention/safety-record-disposal.tasks.js';
import {
  memberFeedbackDisposalTask,
  memberFeedbackNoteDisposalTask,
} from '#engagement/member-feedback/retention/member-feedback-disposal.task.js';
import { PRODUCT_METRICS_DISPOSAL_TASKS } from '#engagement/product-metrics/retention/product-metrics-disposal.tasks.js';
import { userNotificationDisposalTask } from '#engagement/notifications/retention/user-notification-disposal.task.js';
import { userBlockDisposalTask } from '#safety/blocks/retention/user-block-disposal.task.js';
import { SUPPORT_TICKET_DISPOSAL_TASKS } from '#engagement/support/retention/support-ticket-disposal.tasks.js';
import { RETENTION_CORE_DISPOSAL_TASKS } from '#compliance/retention/application/retention-core-disposal.tasks.js';
import { RETENTION_MODEL_CATALOGUE } from '#compliance/retention/catalogue/retention-catalogue.models.js';
import { RETENTION_OUTSIDE_DATABASE_CATALOGUE } from '#compliance/retention/catalogue/retention-catalogue.outside-database.js';
import { ONE_YEAR_DAYS } from '#compliance/retention/catalogue/retention-periods.js';
import type {
  RetentionModelEntry,
  RetentionOutsideDatabaseEntry,
} from '#compliance/retention/catalogue/retention-catalogue.types.js';
import {
  PRISMA_SCHEMA_PATH,
  readRoleGrantMatrix,
  type RoleGrantMatrixRow,
} from '#api-test/support/database/role-grant-inputs.js';

// The retention catalogue (src/compliance/retention/catalogue) is the machine-readable retention rule. These checks keep it equal
// to the schema, the role grant matrix, the policy table and the privacy policy draft, and each check has a positive
// control that breaks one input and expects the check to name it.

const apiRoot = process.cwd();
const workspaceRoot = join(apiRoot, '../..');
const officialPolicyRoot = join(workspaceRoot, 'docs/policies');
const legalSeedDirectory = join(apiRoot, 'prisma/seed-data/reference/legal');
const catalogueRoot = join(apiRoot, 'src/compliance/retention/catalogue');
const disposalRoot = join(apiRoot, 'src/compliance/retention/disposal');

const PRIVACY_RETENTION_TABLE_CAPTION = '주요 보유기간과 파기 기준';
// Task names do not depend on the periods; any settings build the same task list.
const AUTH_RETENTION_SETTINGS = {
  expiredSessionRetentionDays: 30,
  verificationCodeRetentionDays: 7,
  verificationRequestLogRetentionDays: 90,
  loginAttemptRetentionDays: 14,
  securityEventRetentionDays: 365,
};

type Catalogue = Readonly<Record<string, RetentionModelEntry>>;
const CATALOGUE: Catalogue = RETENTION_MODEL_CATALOGUE;
const OUTSIDE: readonly RetentionOutsideDatabaseEntry[] = RETENTION_OUTSIDE_DATABASE_CATALOGUE;

interface SchemaModel {
  readonly fields: ReadonlySet<string>;
  /** First field of every @@index·@@id·@@unique and every field with @id·@unique. */
  readonly leadingIndexFields: ReadonlySet<string>;
  /** Relation fields with their target model and onDelete. */
  readonly relations: readonly { readonly target: string; readonly onDelete: string | null }[];
}

function parseSchema(text: string): Map<string, SchemaModel> {
  const models = new Map<string, SchemaModel>();
  for (const match of text.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gmu)) {
    const [, name, body] = match;
    const fields = new Set<string>();
    const leading = new Set<string>();
    const relations: { target: string; onDelete: string | null }[] = [];
    for (const rawLine of (body ?? '').split('\n')) {
      const line = rawLine.replace(/\/\/.*$/u, '').trim();
      if (line === '') continue;
      const blockIndex = /^@@(?:index|id|unique)\(\[\s*(\w+)/u.exec(line);
      if (blockIndex?.[1]) {
        leading.add(blockIndex[1]);
        continue;
      }
      if (line.startsWith('@@')) continue;
      const field = /^(\w+)\s+(\w+)/u.exec(line);
      if (!field?.[1] || !field[2]) continue;
      fields.add(field[1]);
      if (/\s@(?:id|unique)\b/u.test(line)) leading.add(field[1]);
      if (line.includes('@relation(') && line.includes('fields:')) {
        relations.push({
          target: field[2],
          onDelete: /onDelete:\s*(\w+)/u.exec(line)?.[1] ?? null,
        });
      }
    }
    models.set(name ?? '', { fields, leadingIndexFields: leading, relations });
  }
  return models;
}

function allRules(catalogue: Catalogue) {
  return Object.entries(catalogue).flatMap(([model, entry]) =>
    entry.rules.map((rule) => ({ model, rule })),
  );
}

// 1. Every schema model has a catalogue row, and a cascade rule rides on an `onDelete: Cascade` relation.
function findSchemaViolations(schema: Map<string, SchemaModel>, catalogue: Catalogue): string[] {
  const violations: string[] = [];
  for (const model of schema.keys()) {
    if (!(model in catalogue)) violations.push(`${model}: schema model without a catalogue row`);
  }
  for (const [model, entry] of Object.entries(catalogue)) {
    if (!schema.has(model)) violations.push(`${model}: catalogue row without a schema model`);
    if (entry.personalData && entry.rules.length === 0) {
      violations.push(`${model}: personal data without a rule`);
    }
    if (!entry.personalData && entry.rules.length === 0 && !entry.noRuleReason?.trim()) {
      violations.push(`${model}: no rule and no reason`);
    }
  }
  for (const { model, rule } of allRules(catalogue)) {
    if (rule.execution.kind !== 'cascade') continue;
    const parent = rule.execution.parent;
    const cascades = schema
      .get(model)
      ?.relations.some((relation) => relation.target === parent && relation.onDelete === 'Cascade');
    if (!cascades) violations.push(`${model}: no onDelete Cascade relation to ${parent}`);
  }
  return violations;
}

// 2. The role a rule runs with holds the privileges it needs on the model's table.
function findGrantViolations(
  matrix: readonly RoleGrantMatrixRow[],
  catalogue: Catalogue,
): string[] {
  const violations: string[] = [];
  for (const { model, rule } of allRules(catalogue)) {
    const execution = rule.execution;
    if (execution.kind === 'cascade') continue;
    const held = new Set(
      matrix
        .filter((row) => row.table === model && row.role === execution.role)
        .flatMap((row) => row.privileges),
    );
    for (const privilege of execution.privileges) {
      if (!held.has(privilege)) {
        violations.push(`${model}: ${execution.role} has no ${privilege} (${rule.scope})`);
      }
    }
  }
  return violations;
}

// 3. A clock column exists and an index starts with it, or the row says why not.
function findIndexViolations(schema: Map<string, SchemaModel>, catalogue: Catalogue): string[] {
  const violations: string[] = [];
  for (const { model, rule } of allRules(catalogue)) {
    if (rule.basis.kind !== 'column') continue;
    const { column, index } = rule.basis;
    const schemaModel = schema.get(model);
    if (!schemaModel?.fields.has(column)) {
      violations.push(`${model}.${column}: basis column is not in the schema`);
      continue;
    }
    if (index === 'leading') {
      if (!schemaModel.leadingIndexFields.has(column)) {
        violations.push(`${model}.${column}: no index starts with the basis column`);
      }
    } else if (index.exception.trim() === '') {
      violations.push(`${model}.${column}: index exception without a reason`);
    }
  }
  return violations;
}

interface PolicyTable {
  readonly rows: readonly {
    readonly id: string;
    readonly ruleId: string | null;
    /** The period and disposal cells of the summary row. */
    readonly period: string;
  }[];
  readonly ruleIds: ReadonlySet<string>;
}

function parsePolicy(text: string): PolicyTable {
  const summary = text.split('## 보유기간 총괄')[1]?.split('\n## ')[0] ?? '';
  const rows = [...summary.matchAll(/^\|\s*(\d+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|/gmu)].map(
    (match) => ({
      id: `#${match[1]}`,
      ruleId: /\*\*(DR-R\d+)\*\*/u.exec(match[2] ?? '')?.[1] ?? null,
      period: `${match[3] ?? ''} ${match[4] ?? ''}`,
    }),
  );
  const ruleIds = new Set([...text.matchAll(/\*\*(DR-R\d+)\*\*/gu)].map((match) => match[1] ?? ''));
  return { rows, ruleIds };
}

// Every rule of the policy has an id, and most of them describe how records are split or handled. These say how long
// something stays and are not rows of the summary table, so the reverse check names them. Add a new one here.
const RETENTION_RULES_OUTSIDE_SUMMARY = ['DR-R7', 'DR-R14', 'DR-R24'] as const;

// 4. Policy rows both ways: every cited row exists, every summary row and every retention rule outside the summary is
// cited, and personal data cites one.
function findPolicyRowViolations(
  policy: PolicyTable,
  catalogue: Catalogue,
  outside: readonly RetentionOutsideDatabaseEntry[],
): string[] {
  const violations: string[] = [];
  const known = new Set([...policy.rows.map((row) => row.id), ...policy.ruleIds]);
  const cited = new Set<string>();
  const cite = (owner: string, ids: readonly string[]) => {
    for (const id of ids) {
      cited.add(id);
      if (!known.has(id)) violations.push(`${owner}: policy row ${id} is not in data-retention.md`);
    }
  };
  for (const [model, entry] of Object.entries(catalogue)) {
    cite(model, entry.policyRows);
    if (entry.personalData && entry.policyRows.length === 0) {
      violations.push(`${model}: personal data without a policy row`);
    }
  }
  for (const entry of outside) {
    cite(entry.place, entry.policyRows);
    if (entry.personalData && entry.policyRows.length === 0 && !entry.openWith) {
      violations.push(`${entry.place}: personal data without a policy row`);
    }
  }
  for (const row of policy.rows) {
    if (!cited.has(row.id) && !(row.ruleId && cited.has(row.ruleId))) {
      violations.push(`data-retention.md ${row.id}: summary row not in the catalogue`);
    }
  }
  for (const ruleId of RETENTION_RULES_OUTSIDE_SUMMARY) {
    if (!cited.has(ruleId))
      violations.push(`data-retention.md ${ruleId}: rule not in the catalogue`);
  }
  return violations;
}

function readPrivacyRetentionTable(draft: unknown): Map<string, string> {
  const sections = (draft as { sections?: unknown[] }).sections ?? [];
  const table = sections.find(
    (section): section is { caption: string; rows: string[][] } =>
      typeof section === 'object' &&
      section !== null &&
      (section as { caption?: unknown }).caption === PRIVACY_RETENTION_TABLE_CAPTION,
  );
  return new Map((table?.rows ?? []).map((row) => [row[0] ?? '', row[1] ?? '']));
}

function readPrivacyRetentionRows(draft: unknown): Set<string> {
  return new Set(readPrivacyRetentionTable(draft).keys());
}

// 5. Privacy policy row names exist in the draft table, and personal data names one.
function findPrivacyRowViolations(
  draftRows: ReadonlySet<string>,
  catalogue: Catalogue,
  outside: readonly RetentionOutsideDatabaseEntry[],
): string[] {
  const violations: string[] = [];
  for (const [model, entry] of Object.entries(catalogue)) {
    for (const name of entry.privacyPolicyRows) {
      if (!draftRows.has(name))
        violations.push(`${model}: privacy policy row "${name}" not in the draft`);
    }
    if (entry.personalData && entry.privacyPolicyRows.length === 0) {
      violations.push(`${model}: personal data without a privacy policy row`);
    }
  }
  for (const entry of outside) {
    for (const name of entry.privacyPolicyRows) {
      if (!draftRows.has(name)) {
        violations.push(`${entry.place}: privacy policy row "${name}" not in the draft`);
      }
    }
  }
  return violations;
}

// 6. A rule that keeps rows for a number of days says the same period in a policy row the model cites and, for
// personal data, in a privacy policy row it cites, so the three texts cannot drift apart.
function periodWords(days: number): string {
  return days % ONE_YEAR_DAYS === 0 ? `${days / ONE_YEAR_DAYS}년` : `${days}일`;
}

function findPeriodViolations(
  policy: PolicyTable,
  privacyRows: ReadonlyMap<string, string>,
  catalogue: Catalogue,
): string[] {
  const violations: string[] = [];
  for (const { model, rule } of allRules(catalogue)) {
    if (rule.period.kind !== 'days') continue;
    const words = periodWords(rule.period.days);
    const entry = catalogue[model];
    const cited = new Set<string>(entry?.policyRows ?? []);
    const policyPeriods = policy.rows
      .filter((row) => cited.has(row.id) || (row.ruleId !== null && cited.has(row.ruleId)))
      .map((row) => row.period);
    if (!policyPeriods.some((period) => period.includes(words))) {
      violations.push(`${model}: no cited policy row says ${words} (${rule.scope})`);
    }
    const privacyPeriods = (entry?.privacyPolicyRows ?? []).map(
      (name) => privacyRows.get(name) ?? '',
    );
    if (entry?.personalData && !privacyPeriods.some((period) => period.includes(words))) {
      violations.push(`${model}: no cited privacy policy row says ${words} (${rule.scope})`);
    }
  }
  return violations;
}

function noneYetSet(catalogue: Catalogue): string[] {
  return allRules(catalogue)
    .flatMap(({ model, rule }) =>
      rule.execution.kind === 'none-yet' ? [`${model} #${rule.execution.issue}`] : [],
    )
    .sort();
}

const schemaText = readFileSync(PRISMA_SCHEMA_PATH, 'utf8');
const schema = parseSchema(schemaText);
const policyText = readFileSync(join(officialPolicyRoot, 'data-retention.md'), 'utf8');
const draft: unknown = JSON.parse(
  readFileSync(join(legalSeedDirectory, 'privacy-policy-seventh-revision.draft.json'), 'utf8'),
);

function withoutLine(text: string, pattern: RegExp): string {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => pattern.test(line));
  expect(index, `control line ${pattern.source}`).toBeGreaterThanOrEqual(0);
  return [...lines.slice(0, index), ...lines.slice(index + 1)].join('\n');
}

function added(before: string[], after: string[]): string[] {
  return after.filter((violation) => !before.includes(violation));
}

describe('retention catalogue', () => {
  it('classifies every schema model and rides cascade rules on cascade relations', () => {
    expect(schema.size).toBeGreaterThan(0);
    expect(findSchemaViolations(schema, CATALOGUE)).toEqual([]);
  });

  it('names a model added to a schema copy (positive control)', () => {
    const copy = parseSchema(`${schemaText}\nmodel RetentionCanary {\n  id String @id\n}\n`);

    expect(findSchemaViolations(copy, CATALOGUE)).toEqual([
      'RetentionCanary: schema model without a catalogue row',
    ]);
  });

  it('gives every rule role the privileges it needs in the grant matrix', () => {
    expect(findGrantViolations(readRoleGrantMatrix(), CATALOGUE)).toEqual([]);
  });

  it('names a removed grant (positive control)', () => {
    const matrix = readRoleGrantMatrix().filter(
      (row) => !(row.table === 'UserBookmark' && row.role === 'retention_worker'),
    );

    expect(findGrantViolations(matrix, CATALOGUE)).toEqual([
      'UserBookmark: retention_worker has no DELETE (시즌이 끝난 북마크)',
    ]);
  });

  it('starts an index with every basis column or records why not', () => {
    expect(findIndexViolations(schema, CATALOGUE)).toEqual([]);
  });

  it('names a removed basis index (positive control)', () => {
    const copy = parseSchema(withoutLine(schemaText, /@@index\(\[deletedAt, id\]\)/u));

    expect(findIndexViolations(copy, CATALOGUE)).toEqual([
      'UserAccount.deletedAt: no index starts with the basis column',
    ]);
  });

  it('cites existing policy rows and covers every policy row', () => {
    expect(findPolicyRowViolations(parsePolicy(policyText), CATALOGUE, OUTSIDE)).toEqual([]);
  });

  it('names a removed policy row (positive control)', () => {
    const before = findPolicyRowViolations(parsePolicy(policyText), CATALOGUE, OUTSIDE);
    const after = findPolicyRowViolations(
      parsePolicy(withoutLine(policyText, /^\|\s*17\s*\|/u)),
      CATALOGUE,
      OUTSIDE,
    );

    expect(added(before, after)).toEqual([
      'LoginAttempt: policy row DR-R11 is not in data-retention.md',
      'VerificationCode: policy row DR-R11 is not in data-retention.md',
      'VerificationCodeRequestLog: policy row DR-R11 is not in data-retention.md',
    ]);
  });

  it('names only privacy policy rows of the draft', () => {
    expect(findPrivacyRowViolations(readPrivacyRetentionRows(draft), CATALOGUE, OUTSIDE)).toEqual(
      [],
    );
  });

  it('names a removed privacy policy row (positive control)', () => {
    const rows = readPrivacyRetentionRows(draft);
    const before = findPrivacyRowViolations(rows, CATALOGUE, OUTSIDE);
    rows.delete('알림함');

    expect(added(before, findPrivacyRowViolations(rows, CATALOGUE, OUTSIDE))).toEqual([
      'UserNotification: privacy policy row "알림함" not in the draft',
      'NotificationOutboxEvent: privacy policy row "알림함" not in the draft',
      'NotificationMailOutboxEvent: privacy policy row "알림함" not in the draft',
      'SocketIoAttachment: privacy policy row "알림함" not in the draft',
    ]);
  });

  it('says every day-counted period in a cited policy row and a cited privacy policy row', () => {
    expect(
      findPeriodViolations(parsePolicy(policyText), readPrivacyRetentionTable(draft), CATALOGUE),
    ).toEqual([]);
  });

  it('names a changed period (positive control)', () => {
    const policy = parsePolicy(
      policyText.replace('일반 문의: 종결 후 1년', '일반 문의: 종결 후 2년'),
    );
    const privacyRows = readPrivacyRetentionTable(draft);
    privacyRows.set('차단 기록', '차단을 풀거나 둘 중 한 명이 탈퇴한 때부터 1년 보관 후 삭제');

    expect(findPeriodViolations(policy, privacyRows, CATALOGUE)).toEqual([
      'UserBlock: no cited privacy policy row says 3년 (풀었거나 한 명이 탈퇴한 차단)',
      'SupportTicket: no cited policy row says 1년 (종결 뒤 1년이 지난 일반 문의(신고·차단·이의 신청 분류 제외))',
    ]);
  });

  it('fixes the rules that have no disposal code yet to their work issues', () => {
    expect(noneYetSet(CATALOGUE)).toEqual([
      'ActiveMatch #1219',
      'ConversationMessage #1219',
      'ConversationThread #1219',
      'MatchRequest #1219',
      'SeasonMatchHistoryEntry #1219',
      'SeasonOperationAuditEvent #1219',
      'SeasonParticipant #1219',
      'SeasonParticipantProfileHistory #1219',
      'UserBookmark #1219',
    ]);
    for (const { rule } of allRules(CATALOGUE)) {
      if (rule.execution.kind === 'none-yet')
        expect(rule.execution.firstDeadline.trim()).not.toBe('');
    }
  });

  it('names every disposal task the retention sweep runs, and only those', () => {
    const named = [
      ...new Set(
        allRules(CATALOGUE).flatMap(({ rule }) =>
          rule.execution.kind === 'sweep-task' ? [rule.execution.task] : [],
        ),
      ),
    ].sort();
    const run = [
      ...RETENTION_CORE_DISPOSAL_TASKS,
      ...new AuthRetentionDisposalTasks(AUTH_RETENTION_SETTINGS).all,
      ...SUPPORT_TICKET_DISPOSAL_TASKS,
      ...SAFETY_RECORD_DISPOSAL_TASKS,
      userBlockDisposalTask,
      userNotificationDisposalTask,
      memberFeedbackDisposalTask,
      memberFeedbackNoteDisposalTask,
      ...PRODUCT_METRICS_DISPOSAL_TASKS,
      userAccountDisposalTask,
    ].map((task) => task.name);

    expect(new Set(run).size).toBe(run.length);
    expect([...run].sort()).toEqual(named);
  });

  // Every module may import the retention contract, the catalogue and the disposal task type (apps/api/README.md
  // module boundaries), so it stays pure data and types: it imports only its own files and types of the database
  // package.
  it('keeps the catalogue and the disposal task type a pure contract', () => {
    const impure = [catalogueRoot, disposalRoot].flatMap((root) =>
      readdirSync(root)
        .filter((file) => file.endsWith('.ts'))
        .flatMap((file) =>
          [
            ...readFileSync(join(root, file), 'utf8').matchAll(
              /^(import(?:\s+type)?)\s[^;]*?from\s+'([^']+)'/gmu,
            ),
          ]
            .filter(([, keyword, specifier]) => {
              if (specifier?.startsWith('./')) return false;
              if (specifier?.startsWith('../catalogue/') || specifier?.startsWith('../disposal/'))
                return false;
              return !(keyword === 'import type' && specifier?.startsWith('@repo/database/'));
            })
            .map(([, , specifier]) => `${file}: ${specifier}`),
        ),
    );

    expect(impure).toEqual([]);
  });
});
