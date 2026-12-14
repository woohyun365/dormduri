import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const dbRoot = join(repoRoot, 'infra/database');
const awsRoot = join(repoRoot, 'infra/aws');
const runbooksRoot = join(repoRoot, 'infra/database/runbooks');
const workflowsRoot = join(repoRoot, '.github/workflows');

const requiredFiles = [
  'infra/aws/rds-setup-checklist.md',
  'infra/database/runbooks/backup-restore.md',
  'infra/database/restore-drill-smoke.sh',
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

describe('backup and restore drill readiness boundary', () => {
  it('keeps RDS checklist, restore drill runbook, and helper in expected locations', () => {
    const missingFiles = requiredFiles.filter(
      (relativePath) => !existsSync(join(repoRoot, relativePath)),
    );

    expect(missingFiles).toEqual([]);
    expect(statSync(join(dbRoot, 'restore-drill-smoke.sh')).mode & 0o111).not.toBe(0);
  });

  it('documents RDS backup/PITR setup, private networking, SSL, monitoring, and RPO/RTO evidence', () => {
    const checklist = readFileSync(join(awsRoot, 'rds-setup-checklist.md'), 'utf8');

    expect(checklist).toContain('private subnet');
    expect(checklist).toContain('public access를 비활성화');
    expect(checklist).toContain('automated backup');
    expect(checklist).toContain('PITR');
    expect(checklist).toContain('Backup window');
    expect(checklist).toContain('Deletion protection');
    expect(checklist).toContain('Storage autoscaling');
    expect(checklist).toContain('SSL/TLS');
    expect(checklist).toContain('CloudWatch');
    expect(checklist).toContain('RPO');
    expect(checklist).toContain('RTO');
    expect(checklist).toContain('Multi-AZ');
    expect(checklist).toContain('Cross-region backup');
  });

  it('documents a non-destructive restore drill with migration, role grant, readiness, evidence, and cleanup gates', () => {
    const runbook = readFileSync(join(runbooksRoot, 'backup-restore.md'), 'utf8');

    for (const expected of [
      'Release commit SHA',
      'Source DB identifier',
      'automated backup/PITR',
      'manual snapshot',
      'temporary restored DB',
      'public access',
      'security group',
      'migration baseline',
      'role grant',
      'pnpm api:db:restore-drill:smoke',
      '/health/ready',
      'api-release-smoke.sh',
      'cleanup',
      'secret 없는',
    ]) {
      expect(runbook).toContain(expected);
    }

    expect(runbook).toContain('Production source DB에서 fixture seed, reset');
    expect(runbook).not.toContain('postgresql://...@');
  });

  it('maps restore-drill credentials to the existing role-grant smoke without printing secret values', () => {
    const helper = readDbFile('restore-drill-smoke.sh');

    expect(helper).toContain('--dry-run');
    expect(helper).toContain('RESTORE_DRILL_MIGRATION_DATABASE_URL');
    expect(helper).toContain('RESTORE_DRILL_DATABASE_URL');
    expect(helper).toContain('RESTORE_DRILL_RETENTION_WORKER_DATABASE_URL');
    expect(helper).toContain('RESTORE_DRILL_RETENTION_DISCLOSURE_DATABASE_URL');
    expect(helper).toContain('MIGRATION_DATABASE_URL="$RESTORE_DRILL_MIGRATION_DATABASE_URL"');
    expect(helper).toContain('DATABASE_URL="$RESTORE_DRILL_DATABASE_URL"');
    expect(helper).toContain(
      'RETENTION_WORKER_DATABASE_URL="$RESTORE_DRILL_RETENTION_WORKER_DATABASE_URL"',
    );
    expect(helper).toContain(
      'RETENTION_DISCLOSURE_DATABASE_URL="$RESTORE_DRILL_RETENTION_DISCLOSURE_DATABASE_URL"',
    );
    expect(helper).toContain('smoke-role-grants.sh');
    expect(helper).not.toContain('echo "$RESTORE_DRILL_MIGRATION_DATABASE_URL"');
    expect(helper).not.toContain('echo "$RESTORE_DRILL_DATABASE_URL"');
    expect(helper).not.toContain('echo "$RESTORE_DRILL_RETENTION_WORKER_DATABASE_URL"');
    expect(helper).not.toContain('echo "$RESTORE_DRILL_RETENTION_DISCLOSURE_DATABASE_URL"');
  });

  it('exposes package scripts for the restore drill smoke helper', () => {
    const rootPackage = readJson('package.json');
    const apiPackage = readJson('apps/api/package.json');

    expect(rootPackage.scripts).toMatchObject({
      'api:db:restore-drill:smoke': 'pnpm --dir apps/api db:restore-drill:smoke',
    });
    expect(apiPackage.scripts).toMatchObject({
      'db:restore-drill:smoke': '../../infra/database/restore-drill-smoke.sh',
    });
  });

  // The RDS security group admits only the user host and the backoffice host (two /32, D-AB5), so a GitHub-hosted runner
  // cannot reach a restored DB. The operator runs the drill by hand: the migrate image one-off on the user host for the DB
  // smoke, a temporary API container there outside the compose project for readiness, and SSM port forwarding through the
  // backoffice host only for the operator's own read-only user. Production migration and runtime credentials stay with
  // the host role.
  it('runs the restore drill by hand on the user host and keeps no GitHub-hosted restore drill workflow', () => {
    expect(existsSync(join(workflowsRoot, 'api-restore-drill-manual.yml'))).toBe(false);
    const workflowsWithDrill = readdirSync(workflowsRoot)
      .filter((name) => /\.ya?ml$/u.test(name))
      .filter((name) => {
        const workflow = readFileSync(join(workflowsRoot, name), 'utf8');
        return workflow.includes('restore-drill') || workflow.includes('RESTORE_DRILL_');
      });
    expect(workflowsWithDrill).toEqual([]);

    const runbook = readFileSync(join(runbooksRoot, 'backup-restore.md'), 'utf8');
    for (const expected of [
      'GitHub-hosted runner',
      'SSM 포트 포워딩',
      '임시 API container',
      "'<migrate image digest>' restore-drill",
      'host role만 꺼내',
      '노트북·shell history',
      'compose project 밖',
      '디렉터리 0500·파일 0400, 소유 10001:10001',
      '--cap-drop ALL',
      '--memory 1408m',
      'MemAvailable',
      'LIFECYCLE_SWEEP_ENABLED=false',
      'AUTH_MAIL_DISPATCHER_ENABLED=false',
      'CHAT_REALTIME_DISPATCHER_ENABLED=false',
      'http://127.0.0.1:',
      '중간 단계 실패',
      "RESTORE_DRILL_EXPECTED_HOST='<복원 endpoint>'",
      "RESTORE_DRILL_SOURCE_HOST='<원본 endpoint>'",
      'restore_target_verified=pass|fail',
      '`cmp`로 같은지 확인한다',
    ]) {
      expect(runbook).toContain(expected);
    }
  });

  // data-retention.md DR-R14: a restored copy is put back in step before traffic. The withdrawals after the restore point
  // are applied again, every session ends, unsent verification code mails go and nothing stays due; only counts are
  // recorded, and the account file is deleted before traffic opens.
  it('documents the switch to a restored copy with the restore replay one-off, counts only and file deletion', () => {
    const runbook = readFileSync(join(runbooksRoot, 'backup-restore.md'), 'utf8');
    const section = runbook.split('## 운영을 복원본으로 바꿀 때')[1] ?? '';

    expect([...section.matchAll(/^(\d+)\. /gmu)].map((match) => Number(match[1]))).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    for (const expected of [
      '식별자를 기록하지 않는다',
      'LIFECYCLE_SWEEP_ENABLED=false',
      'AUTH_MAIL_DISPATCHER_ENABLED=false',
      'CHAT_REALTIME_DISPATCHER_ENABLED=false',
      '자기 사람 조회 user',
      "INTERVAL '10 minutes'",
      'shell history에 남지 않는다',
      '--no-accounts',
      'node dist/account-lifecycle/restore-replay/restore-replay.cli.js',
      '--accounts /run/restore-replay/accounts.csv',
      '원래 탈퇴 시각',
      'seasonBlocked',
      '모든 session을 끝내고',
      '나가지 않은 인증 code 메일',
      '`retention_sweep`을 기한 지난 행이 없을 때까지',
      '`DataDisposalRecord`',
      '계정 파일과 임시 replay 디렉터리를 지우고',
      'replay_season_blocked=<number>',
      'temporary_files_deleted=yes|no',
    ]) {
      expect(section).toContain(expected);
    }
    expect(
      existsSync(
        join(repoRoot, 'apps/api/src/account-lifecycle/restore-replay/restore-replay.cli.ts'),
      ),
    ).toBe(true);

    // The quarterly drill practises the one-off on the temporary restored DB.
    expect(runbook).toContain('[restore replay one-off](#운영을-복원본으로-바꿀-때)');
    expect(runbook).toContain('restore_replay=pass|fail');

    const policy = readRepoFile('docs/policies/data-retention.md');
    expect(policy).toContain('backup-restore.md#운영을-복원본으로-바꿀-때');
    expect(policy).not.toContain('그 절차는 아직 없다');
    const dbReadme = readRepoFile('infra/database/README.md');
    expect(dbReadme).toContain('월 1회 파기 확인');
    expect(dbReadme).toContain('Procedure 14');
  });

  it('connects restore drill evidence to its DB runbook and official readiness owner', () => {
    const dbReadme = readRepoFile('infra/database/README.md');
    const deployReadme = readRepoFile('infra/user-host/README.md');
    const policy = readRepoFile('docs/policies/production-runtime-safety.md');

    for (const doc of [dbReadme, policy]) {
      expect(doc).toMatch(/[Bb]ackup\/restore/);
      expect(doc).toContain('restore drill');
      expect(doc).not.toMatch(/구현 예정|후속 단계|이 plan|Phase \d+에서/);
    }

    expect(dbReadme).toContain('pnpm api:db:restore-drill:smoke');
    expect(dbReadme).toContain('infra/database/runbooks/backup-restore.md');
    expect(deployReadme).toContain('infra/database/README.md');
    expect(deployReadme).not.toContain('.github/workflows/api-restore-drill-manual.yml');
    expect(policy).toMatch(/PRS-R32\*\*[^\n]*user host/u);
    expect(policy).toContain('backup restore 미검증');
  });
});
