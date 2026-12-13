import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const apiRoot = process.cwd();
const apiSourceRoot = join(apiRoot, 'src');
const sqlRoot = join(apiRoot, '../../packages/database/prisma/sql');
const retentionRoot = join(apiSourceRoot, 'retention');
const lifecycleRoot = join(apiSourceRoot, 'lifecycle');

function readSource(path: string) {
  return readFileSync(path, 'utf8');
}

function relativeSourcePath(path: string) {
  return relative(apiRoot, path).split(sep).join('/');
}

// Who may import retention (the participation port) and retention importing no feature module are apps/api
// ESLint no-restricted-imports rules; this spec keeps the checks that are not imports.
describe('retention product architecture boundary', () => {
  it('keeps retention sweep tasks on the retention sweep port and the state sweep off it', () => {
    const retentionSweepAdapterSource = readSource(
      join(lifecycleRoot, 'adapters/retention-sweep-tasks.adapter.ts'),
    );
    const lifecycleSweepAdapterSource = readSource(
      join(lifecycleRoot, 'adapters/lifecycle-sweep-tasks.adapter.ts'),
    );
    const lifecycleModuleSource = readSource(join(lifecycleRoot, 'lifecycle.module.ts'));

    expect(retentionSweepAdapterSource).toContain('retentionSweep: RetentionSweepPort');
    expect(lifecycleModuleSource).toMatch(/inject: \[RETENTION_SWEEP_PORT, /);
    expect(lifecycleSweepAdapterSource).not.toMatch(/RETENTION_SWEEP_PORT|RetentionSweepPort/);
  });

  // The retention_worker connection may delete and rewrite retained rows. Retention core takes it for the sweep and
  // the withdrawal takes it for its transaction; a disposal task gets a batch transaction from the sweep instead.
  it('keeps the retention_worker connection to the database owner, the retention sweep and the withdrawal', () => {
    const holders = readdirSync(apiSourceRoot, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
      .filter((file) =>
        readSource(join(apiSourceRoot, file)).includes('RetentionWorkerPrismaService'),
      )
      .map((file) => file.split(sep).join('/'))
      .sort();

    expect(holders).toEqual([
      'account-lifecycle/account-deletion/account-deletion.service.ts',
      'account-lifecycle/account-deletion/request-account-deletion.command.ts',
      'platform/database/prisma.module.ts',
      'platform/database/prisma.service.ts',
      'retention/application/retention-sweep.service.ts',
    ]);
  });

  it('keeps queue-like retention SQL bounded, ordered, and skip-locked', () => {
    const archiveClaimSql = readSource(join(sqlRoot, 'claimRetentionArchiveJobs.sql'));
    const reviewClaimSql = readSource(join(sqlRoot, 'claimRetentionReviewJobs.sql'));
    const accessLogDisposalSql = readSource(join(sqlRoot, 'disposeDueRetentionAccessLogs.sql'));

    expect({
      archiveClaim: {
        skipLocked: /FOR UPDATE SKIP LOCKED/.test(archiveClaimSql),
        deterministicOrder: /ORDER BY "nextRunAt" ASC, "createdAt" ASC, "id" ASC/.test(
          archiveClaimSql,
        ),
        boundedLimit: /LIMIT \$3/.test(archiveClaimSql),
        ownsUpdatedAt: /"updatedAt"\s*=\s*\$1/.test(archiveClaimSql),
      },
      reviewClaim: {
        skipLocked: /FOR UPDATE SKIP LOCKED/.test(reviewClaimSql),
        deterministicOrder: /ORDER BY "dueAt" ASC, "createdAt" ASC, "id" ASC/.test(reviewClaimSql),
        boundedLimit: /LIMIT \$3/.test(reviewClaimSql),
        ownsUpdatedAt: /"updatedAt"\s*=\s*\$1/.test(reviewClaimSql),
      },
      accessLogDisposal: {
        skipLocked: /FOR UPDATE SKIP LOCKED/.test(accessLogDisposalSql),
        deterministicOrder: /ORDER BY "logRetentionHoldUntil" ASC, "id" ASC/.test(
          accessLogDisposalSql,
        ),
        boundedLimit: /LIMIT \$2/.test(accessLogDisposalSql),
        avoidsRawPayloadColumns: !/"(?:encryptedIdentifierPayload|encryptedPayload|payload)"/.test(
          accessLogDisposalSql,
        ),
      },
    }).toEqual({
      archiveClaim: {
        skipLocked: true,
        deterministicOrder: true,
        boundedLimit: true,
        ownsUpdatedAt: true,
      },
      reviewClaim: {
        skipLocked: true,
        deterministicOrder: true,
        boundedLimit: true,
        ownsUpdatedAt: true,
      },
      accessLogDisposal: {
        skipLocked: true,
        deterministicOrder: true,
        boundedLimit: true,
        avoidsRawPayloadColumns: true,
      },
    });
  });

  it('keeps archive target registry as thin dispatch without source row transformations', () => {
    const registrySource = readSource(
      join(retentionRoot, 'archive-jobs/targets/archive-target-handlers.ts'),
    );
    const expectedOwnerHandlerFiles = [
      join(apiSourceRoot, 'profiles/identity/retention/nickname-audit-archive.handler.ts'),
      join(apiSourceRoot, 'profiles/identity/retention/academic-identity-audit-archive.handler.ts'),
      join(apiSourceRoot, 'profiles/identity/retention/identity-retention-targets.ts'),
      join(
        apiSourceRoot,
        'season-participants/retention/season-profile-history-archive.handler.ts',
      ),
      join(apiSourceRoot, 'season-participants/retention/season-participant-retention-targets.ts'),
      join(apiSourceRoot, 'matches/history/retention/match-history-archive.handler.ts'),
      join(apiSourceRoot, 'matches/history/retention/match-retention-targets.ts'),
      join(apiSourceRoot, 'chat/retention/thread-retention-archive.handler.ts'),
      join(apiSourceRoot, 'chat/retention/conversation-retained-body.service.ts'),
      join(apiSourceRoot, 'chat/retention/chat-retention-targets.ts'),
      join(apiSourceRoot, 'account-lifecycle/retention/auth-security-record-archive.handler.ts'),
      join(apiSourceRoot, 'account-lifecycle/retention/account-lifecycle-retention-targets.ts'),
    ];

    expect(
      expectedOwnerHandlerFiles.filter((file) => !existsSync(file)).map(relativeSourcePath),
    ).toEqual([]);
    const vaultTransformation = /retainVaultPayloadTx|ensureRetentionCaseTx/;
    const sourceRows =
      /UserDisplayIdentityNicknameChangeEvent|UserAcademicIdentityChangeEvent|SeasonParticipantProfileHistory|SeasonMatchHistoryEntry|ConversationMessage/;
    const nicknameHandlerSource = readSource(expectedOwnerHandlerFiles[0]!);

    // The owner handler holds the transformation the registry must not.
    expect(vaultTransformation.test(nicknameHandlerSource)).toBe(true);
    expect(sourceRows.test(nicknameHandlerSource)).toBe(true);
    expect(vaultTransformation.test(registrySource)).toBe(false);
    expect(sourceRows.test(registrySource)).toBe(false);
  });
});
