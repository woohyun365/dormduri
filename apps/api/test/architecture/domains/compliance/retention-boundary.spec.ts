import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const apiRoot = process.cwd();
const apiSourceRoot = join(apiRoot, 'src');
const sqlRoot = join(apiRoot, '../../packages/database/prisma/sql');
const retentionRoot = join(apiSourceRoot, 'compliance/retention');
const lifecycleRoot = join(apiSourceRoot, 'app/lifecycle');

function readSource(path: string) {
  return readFileSync(path, 'utf8');
}

function relativeSourcePath(path: string) {
  return relative(apiRoot, path).split(sep).join('/');
}

// Who may import retention (the participation port) and retention importing no feature module are judged by
// the context graph test (test/architecture/contexts); this spec keeps the checks that are not imports.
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
      'compliance/retention/application/retention-sweep.service.ts',
      'platform/database/prisma.module.ts',
      'platform/database/prisma.service.ts',
      'user/account-lifecycle/account-deletion/account-deletion.service.ts',
      'user/account-lifecycle/account-deletion/request-account-deletion.command.ts',
    ]);
  });

  it('keeps queue-like retention SQL bounded, ordered, and skip-locked', () => {
    const archiveClaimSql = readSource(join(sqlRoot, 'claimRetentionArchiveJobs.sql'));
    // The retention core disposal tasks: each takes a bounded ordered batch of unlocked rows, deletes it and adds the
    // count to today's DataDisposalRecord row in the same statement. The retention-case task locks its batch in a
    // statement of its own first and its disposal statement checks the locked cases again under a new snapshot. Access
    // log rows are never updated, only an earlier step of the same sweep changes a registration block and only the sweep
    // deletes a link to an account signed up again, so those batches take no row lock.
    const unlockedTasks = new Set([
      'retention-access-log',
      'registration-block',
      'account-carryover',
    ]);
    const disposalSql: Record<string, { take: string; dispose: string }> = {
      'retained-vault-object': same('disposeDueRetainedVaultObjects.sql'),
      'retained-identity-anchor': same('disposeDueRetainedIdentities.sql'),
      'detached-archive-job': same('disposeDetachedRetainedIdentityArchiveJobs.sql'),
      'retention-case': {
        take: readSource(join(sqlRoot, 'lockOrphanRetentionCases.sql')),
        dispose: readSource(join(sqlRoot, 'disposeOrphanRetentionCases.sql')),
      },
      'retention-access-log': same('disposeDueRetentionAccessLogs.sql'),
      'registration-block': same('disposeEndedRegistrationBlocks.sql'),
      'account-carryover': same('disposeEndedAccountCarryovers.sql'),
      'data-disposal-record': same('disposeOldDataDisposalRecords.sql'),
    };
    const holdCheck = /NOT EXISTS \(\s*SELECT 1 FROM "Retained(?:Identity|VaultObject)Hold"/g;

    expect({
      archiveClaim: {
        skipLocked: /FOR UPDATE SKIP LOCKED/.test(archiveClaimSql),
        deterministicOrder: /ORDER BY "nextRunAt" ASC, "createdAt" ASC, "id" ASC/.test(
          archiveClaimSql,
        ),
        boundedLimit: /LIMIT \$3/.test(archiveClaimSql),
        ownsUpdatedAt: /"updatedAt"\s*=\s*\$1/.test(archiveClaimSql),
      },
      disposals: Object.fromEntries(
        Object.entries(disposalSql).map(([task, { take, dispose }]) => [
          task,
          {
            skipLocked: /FOR UPDATE SKIP LOCKED/.test(take),
            deterministicOrder: /ORDER BY [^\n]+ ASC, [^\n]+ ASC\n/.test(take),
            boundedLimit: /LIMIT \$[12]::int/.test(take),
            recordsInSameStatement: /INSERT INTO "DataDisposalRecord"/.test(dispose),
            avoidsRawPayloadColumns:
              !/"(?:encryptedIdentifierPayload|encryptedPayload|payload)"/.test(take + dispose),
          },
        ]),
      ),
      caseRecheck: {
        disposesLockedIdsOnly: /retention_case\.id = ANY\(\$1::text\[\]\)/.test(
          disposalSql['retention-case']!.dispose,
        ),
        holdChecksAfterLock: disposalSql['retention-case']!.dispose.match(holdCheck)?.length,
      },
    }).toEqual({
      archiveClaim: {
        skipLocked: true,
        deterministicOrder: true,
        boundedLimit: true,
        ownsUpdatedAt: true,
      },
      disposals: Object.fromEntries(
        Object.keys(disposalSql).map((task) => [
          task,
          {
            skipLocked: !unlockedTasks.has(task),
            deterministicOrder: true,
            boundedLimit: true,
            recordsInSameStatement: true,
            avoidsRawPayloadColumns: true,
          },
        ]),
      ),
      caseRecheck: { disposesLockedIdsOnly: true, holdChecksAfterLock: 2 },
    });

    function same(file: string) {
      const sql = readSource(join(sqlRoot, file));
      return { take: sql, dispose: sql };
    }
  });

  it('keeps archive target registry as thin dispatch without source row transformations', () => {
    const registrySource = readSource(
      join(retentionRoot, 'archive-jobs/targets/archive-target-handlers.ts'),
    );
    const expectedOwnerHandlerFiles = [
      join(apiSourceRoot, 'user/profiles/identity/retention/nickname-audit-archive.handler.ts'),
      join(
        apiSourceRoot,
        'user/profiles/identity/retention/academic-identity-audit-archive.handler.ts',
      ),
      join(apiSourceRoot, 'user/profiles/identity/retention/identity-retention-targets.ts'),
      join(
        apiSourceRoot,
        'matching/season-participants/retention/season-profile-history-archive.handler.ts',
      ),
      join(
        apiSourceRoot,
        'matching/season-participants/retention/season-participant-retention-targets.ts',
      ),
      join(apiSourceRoot, 'matching/matches/history/retention/match-history-archive.handler.ts'),
      join(apiSourceRoot, 'matching/matches/history/retention/match-retention-targets.ts'),
      join(apiSourceRoot, 'matching/chat/retention/thread-retention-archive.handler.ts'),
      join(apiSourceRoot, 'matching/chat/retention/conversation-retained-body.service.ts'),
      join(apiSourceRoot, 'matching/chat/retention/chat-retention-targets.ts'),
      join(
        apiSourceRoot,
        'user/account-lifecycle/retention/auth-security-record-archive.handler.ts',
      ),
      join(
        apiSourceRoot,
        'user/account-lifecycle/retention/account-lifecycle-retention-targets.ts',
      ),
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
