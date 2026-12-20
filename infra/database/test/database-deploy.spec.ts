import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const dbRoot = join(repoRoot, 'infra/database');

const requiredDbFiles = [
  'README.md',
  'bootstrap-roles.sh',
  'migrate-deploy.sh',
  'apply-role-grants.sh',
  'smoke-role-grants.sh',
];

function readRepoFile(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), 'utf8');
}

function readDbFile(relativePath: string): string {
  return readFileSync(join(dbRoot, relativePath), 'utf8');
}

function readJson(relativePath: string): { scripts?: Record<string, string> } {
  return JSON.parse(readRepoFile(relativePath)) as { scripts?: Record<string, string> };
}

describe('production database deploy boundary', () => {
  it('keeps DB deploy runbook and scripts under infra/database', () => {
    const missingFiles = requiredDbFiles.filter(
      (relativePath) => !existsSync(join(dbRoot, relativePath)),
    );

    expect(missingFiles).toEqual([]);

    for (const script of requiredDbFiles.filter((file) => file.endsWith('.sh'))) {
      expect(statSync(join(dbRoot, script)).mode & 0o111).not.toBe(0);
    }
  });

  it('runs production migration through MIGRATION_DATABASE_URL and Prisma migrate deploy', () => {
    const script = readDbFile('migrate-deploy.sh');

    expect(script).toContain('MIGRATION_DATABASE_URL');
    expect(script).toContain('NODE_ENV=production');
    expect(script).toContain('DIRECT_URL="$MIGRATION_DATABASE_URL"');
    expect(script).toContain('DATABASE_URL="$MIGRATION_DATABASE_URL"');
    expect(script).toContain('exec prisma migrate deploy --schema prisma/schema.prisma');
    expect(script).not.toContain('prisma db push');
    expect(script).not.toContain('migrate dev');
    expect(script).not.toContain('echo "$MIGRATION_DATABASE_URL"');
  });

  it('applies the grant table in one psql transaction with error-stop semantics', () => {
    const script = readDbFile('apply-role-grants.sh');

    expect(script).toContain('MIGRATION_DATABASE_URL');
    expect(script).toContain('psql "$MIGRATION_DATABASE_URL"');
    expect(script).toContain('-v ON_ERROR_STOP=1');
    expect(script).toContain('--single-transaction');
    expect(script).toContain('role-grant-matrix.csv');
    expect(script).toContain('column-classes.csv');
    expect(script).toContain('\\\\copy pg_temp.role_grant_matrix FROM');
    expect(script.indexOf('-f "$inputs_sql"')).toBeLessThan(script.indexOf('-f "$defaults_sql"'));
    expect(script.indexOf('-f "$defaults_sql"')).toBeLessThan(script.indexOf('-f "$apply_sql"'));
    expect(script).toContain('DB_GRANT_SCHEMA');
    expect(script).not.toContain('echo "$MIGRATION_DATABASE_URL"');
  });

  it('smokes every LOGIN user against the grant table read-only without destructive DDL or DML', () => {
    const script = readDbFile('smoke-role-grants.sh');

    expect(script).toContain('MIGRATION_DATABASE_URL');
    expect(script).toContain('DATABASE_URL');
    expect(script).toContain('RETENTION_WORKER_DATABASE_URL');
    expect(script).not.toContain('RETENTION_DISCLOSURE_DATABASE_URL');
    expect(script).toContain('role-grant-matrix.csv');
    expect(script).toContain('smoke-role-grants.sql');
    expect(script).toContain("-c 'SET default_transaction_read_only = on'");
    expect(script).toContain('check_login DATABASE_URL app_runtime UserAccount RetainedIdentity');
    expect(script).toContain("*'permission denied'*");
    expect(script).toContain('DB_EXPECTED_TABLE_OWNER');
    expect(script).not.toMatch(/\b(CREATE|DROP|ALTER|TRUNCATE)\b/);
    expect(script).not.toMatch(/\bDELETE\s+FROM\b/);
    expect(script).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/);
    expect(script).not.toMatch(/\bINSERT\s+INTO\b/);
    expect(script).not.toContain('echo "$DATABASE_URL"');
  });

  it('exposes explicit package scripts for one-off DB deploy gates', () => {
    const rootPackage = readJson('package.json');
    const apiPackage = readJson('apps/api/package.json');

    expect(rootPackage.scripts).toMatchObject({
      'api:db:bootstrap-roles': 'pnpm --dir apps/api db:bootstrap-roles',
      'api:db:deploy:migrate': 'pnpm --dir apps/api db:deploy:migrate',
      'api:db:deploy:role-grants': 'pnpm --dir apps/api db:deploy:role-grants',
      'api:db:deploy:smoke': 'pnpm --dir apps/api db:deploy:smoke',
    });
    expect(apiPackage.scripts).toMatchObject({
      'db:bootstrap-roles': '../../infra/database/bootstrap-roles.sh',
      'db:deploy:migrate': '../../infra/database/migrate-deploy.sh',
      'db:deploy:role-grants': '../../infra/database/apply-role-grants.sh',
      'db:deploy:smoke': '../../infra/database/smoke-role-grants.sh',
    });
  });

  it('keeps migration and role grant execution outside API container startup', () => {
    const dockerfile = readRepoFile('apps/api/docker/Dockerfile');
    const entrypoint = readRepoFile('apps/api/docker/entrypoint.sh');
    const deployReadme = readRepoFile('infra/user-host/README.md');
    const dbReadme = readDbFile('README.md');

    expect(dockerfile).not.toContain('prisma migrate deploy');
    expect(dockerfile).not.toContain('prisma db push');
    expect(entrypoint).not.toContain('migrate-deploy.sh');
    expect(entrypoint).not.toContain('apply-role-grants.sh');
    expect(entrypoint).not.toContain('smoke-role-grants.sh');
    expect(deployReadme).toContain('migration과 role grant: `infra/database/`');
    expect(dbReadme).toContain('# Database operator scripts');
    expect(dbReadme).toContain('pnpm api:db:deploy:migrate');
    expect(dbReadme).toContain('pnpm api:db:deploy:role-grants');
    expect(dbReadme).toContain('pnpm api:db:deploy:smoke');
    expect(dbReadme).toContain('prisma migrate deploy');
    expect(dbReadme).toContain('prisma db push');
  });

  it('keeps passwords out of every DB script and LOGIN user creation in the master bootstrap only', () => {
    const grantScript = readDbFile('apply-role-grants.sh');
    const bootstrapScript = readDbFile('bootstrap-roles.sh');
    const bootstrapSql = readRepoFile('packages/database/prisma/role-grants/bootstrap-roles.sql');
    const dbReadme = readDbFile('README.md');
    const policy = readRepoFile('docs/policies/production-runtime-safety.md');

    // PRS-R29: the grant path (wrapper and every SQL it runs) never creates roles or
    // memberships; only the master bootstrap does.
    const grantSqlFiles = [
      'apply-role-grants.sql',
      'database-defaults.sql',
      'role-grant-inputs.sql',
      'smoke-role-grants.sql',
    ];
    for (const [name, source] of [
      ['apply-role-grants.sh', grantScript],
      ...grantSqlFiles.map((file) => [
        file,
        readRepoFile(`packages/database/prisma/role-grants/${file}`)
          .split('\n')
          .filter((line) => !line.trimStart().startsWith('--'))
          .join('\n'),
      ]),
    ] as const) {
      expect(source, name).not.toMatch(/\bCREATE\s+(USER|ROLE)\b/);
      expect(source, name).not.toMatch(/\bALTER\s+ROLE\b/);
      expect(source, name).not.toMatch(/\bPASSWORD\b/);
      expect(source, name).not.toMatch(/\bGRANT\s+(\w+|%I|%s)\s+TO\b/);
    }
    expect(bootstrapScript).toContain('BOOTSTRAP_DATABASE_URL');
    expect(bootstrapScript).not.toContain('echo "$BOOTSTRAP_DATABASE_URL"');
    expect(bootstrapScript).not.toMatch(/\bPASSWORD\b/);
    expect(bootstrapSql).not.toMatch(/\bPASSWORD\b/);
    expect(dbReadme).toContain('bootstrap은 비밀번호를 정하지 않는다');
    expect(dbReadme).toContain('`\\password`');
    expect(policy).toContain('schema/table privilege baseline 적용을 소유한다');
  });
});

const script = join(repoRoot, 'infra/database/check-auth-mail-outbox.sh');
const LOCAL_URL = 'postgresql://dormduri_migrator:pw@localhost:5432/dormduri';
const CLOSED_SINCE = '2026-12-16T09:00:00Z';

// psql stand-in: records every query and answers the two the outbox check sends. FAKE_AFTER·FAKE_BEFORE are the row counts
// at or after and before the closed time; the grouped query answers one enum line per non-empty group.
const FAKE_PSQL = `#!/bin/sh
shift
query=
while [ "$#" -gt 0 ]; do
  case "$1" in -c) printf '%s\\n' "$2" >>"$FAKE_PSQL_LOG"; query=$2; shift 2 ;; *) shift ;; esac
done
case "$query" in
  *'FILTER (WHERE'*) echo "$FAKE_AFTER $FAKE_BEFORE" ;;
  *'GROUP BY'*) echo 'mailKind=PASSWORD_CHANGED status=FAILED category=CONFIG_INVALID count=2' ;;
esac
exit 0
`;

let directory: string | undefined;
afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = undefined;
});

function check(env: Record<string, string>, counts = { after: '0', before: '2' }) {
  directory = mkdtempSync(join(tmpdir(), 'outbox-check-'));
  const log = join(directory, 'psql.log');
  writeFileSync(join(directory, 'psql'), FAKE_PSQL);
  chmodSync(join(directory, 'psql'), 0o755);
  writeFileSync(log, '');
  const result = spawnSync('sh', [script], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      PATH: `${directory}:${process.env.PATH ?? ''}`,
      FAKE_PSQL_LOG: log,
      FAKE_AFTER: counts.after,
      FAKE_BEFORE: counts.before,
      MIGRATION_DATABASE_URL: LOCAL_URL,
      ...env,
    },
  });
  const queries = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return { status: result.status, output: `${result.stdout}${result.stderr}`, queries };
}

// API 배포 document의 outbox 단계(rollout 전): Auth가 닫힌 단계면 닫힌 뒤 만든 메일 행만 막고 그 전(Auth가 열려 있던 때)의 행은
// 수만 낸다. 열린 단계는 행 수만 내고 통과한다. 출력에는 수와 enum 값만 있다.
describe('auth mail outbox check by Auth stage', () => {
  it('Auth 닫힌 단계에서 닫힌 시각 전의 행(예: 열려 있던 때의 FAILED 행)은 수만 내고 통과한다', () => {
    const result = check({
      AUTH_MAIL_OUTBOX_STAGE: 'closed',
      AUTH_MAIL_OUTBOX_CLOSED_SINCE: CLOSED_SINCE,
    });
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('2 rows from before Auth closed (not a stop)');
    expect(result.output).toContain(
      'earlier row mailKind=PASSWORD_CHANGED status=FAILED category=CONFIG_INVALID count=2',
    );
    expect(result.output).toContain('no row since Auth closed');
  });

  it('Auth 닫힌 단계에서 닫힌 뒤 만든 행이 하나라도 있으면 상태와 관계없이 실패한다', () => {
    const result = check(
      { AUTH_MAIL_OUTBOX_STAGE: 'closed', AUTH_MAIL_OUTBOX_CLOSED_SINCE: CLOSED_SINCE },
      { after: '1', before: '0' },
    );
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(`has 1 rows created since Auth closed (${CLOSED_SINCE})`);
    expect(
      result.queries.some((query) =>
        query.includes(`"createdAt" >= TIMESTAMPTZ '${CLOSED_SINCE}'`),
      ),
    ).toBe(true);
  });

  it('Auth 열린 단계는 종류·상태·오류 분류별 수만 내고 통과한다', () => {
    const result = check({ AUTH_MAIL_OUTBOX_STAGE: 'open' }, { after: '5', before: '5' });
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('stage=open (rows do not stop the deploy)');
    expect(result.output).toContain(
      'row mailKind=PASSWORD_CHANGED status=FAILED category=CONFIG_INVALID count=2',
    );
  });

  it('모든 조회는 읽기 전용 transaction이다', () => {
    const result = check({
      AUTH_MAIL_OUTBOX_STAGE: 'closed',
      AUTH_MAIL_OUTBOX_CLOSED_SINCE: CLOSED_SINCE,
    });
    expect(result.status, result.output).toBe(0);
    const reads = result.queries.filter((query) => query.startsWith('SELECT'));
    const guards = result.queries.filter(
      (query) => query === 'SET default_transaction_read_only = on',
    );
    expect(reads.length).toBeGreaterThan(0);
    expect(guards).toHaveLength(reads.length);
  });

  it('단계가 없거나 다르면, 닫힌 시각이 정해진 모양이 아니면 DB에 닿기 전에 64로 끝난다', () => {
    const envs: Record<string, string>[] = [
      {},
      { AUTH_MAIL_OUTBOX_STAGE: 'paused' },
      { AUTH_MAIL_OUTBOX_STAGE: 'closed' },
      { AUTH_MAIL_OUTBOX_STAGE: 'closed', AUTH_MAIL_OUTBOX_CLOSED_SINCE: '2026-12-16 09:00:00' },
      {
        AUTH_MAIL_OUTBOX_STAGE: 'closed',
        AUTH_MAIL_OUTBOX_CLOSED_SINCE: "2026-12-16T09:00:00Z' OR 'a'='a",
      },
    ];
    for (const env of envs) {
      const result = check(env);
      expect(result.status, JSON.stringify(env)).toBe(64);
      expect(result.queries, JSON.stringify(env)).toEqual([]);
    }
  });

  it('dry-run은 단계를 검사하고 DB에 닿지 않는다', () => {
    const closed = spawnSync('sh', [script, '--dry-run'], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH ?? '',
        MIGRATION_DATABASE_URL: LOCAL_URL,
        AUTH_MAIL_OUTBOX_STAGE: 'closed',
        AUTH_MAIL_OUTBOX_CLOSED_SINCE: CLOSED_SINCE,
      },
    });
    expect(closed.status).toBe(0);
    expect(closed.stdout).toContain(`created at or after ${CLOSED_SINCE}`);
    expect(closed.stdout).not.toContain('pw@');
  });
});
