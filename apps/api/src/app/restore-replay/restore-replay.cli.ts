#!/usr/bin/env node
// The restore replay one-off of the API image (infra/database/runbooks/backup-restore.md, data-retention.md DR-R14):
// after a backup restore and before traffic, it withdraws again the accounts that withdrew after the restore point,
// ends every session, discards the verification code mails that had not gone out and runs the retention sweep until
// no row is due. It prints one JSON line of counts and never an account id.
import { readFileSync } from 'node:fs';
import {
  describeRuntimeEnvironmentPreparationFailure,
  prepareRuntimeEnvironment,
  RuntimeEnvironmentPreparationError,
} from '../../platform/runtime/bootstrap/prepare-runtime-environment.js';
import {
  parseRestoreReplayAccounts,
  parseRestoreReplayArguments,
  RestoreReplayAccountsError,
  RestoreReplayUsageError,
  type RestoreReplayAccount,
} from './restore-replay-accounts.js';

const EXIT_INCOMPLETE = 1;
const EXIT_USAGE = 64;
const EXIT_INPUT = 65;

function writeLine(stream: NodeJS.WriteStream, value: Record<string, unknown>) {
  stream.write(`${JSON.stringify(value)}\n`);
}

function errorType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

function readAccounts(argv: readonly string[]): RestoreReplayAccount[] | null {
  const args = parseRestoreReplayArguments(argv);
  return args.sweepOnly
    ? null
    : parseRestoreReplayAccounts(readFileSync(args.accountsPath, 'utf8'));
}

async function main(): Promise<number> {
  let accounts: RestoreReplayAccount[] | null;
  try {
    accounts = readAccounts(process.argv.slice(2));
  } catch (error) {
    if (error instanceof RestoreReplayUsageError) {
      process.stderr.write(`${error.message}\n`);
      return EXIT_USAGE;
    }
    writeLine(process.stderr, {
      level: 'error',
      event: 'restore_replay_input_invalid',
      ...(error instanceof RestoreReplayAccountsError
        ? { line: error.lineNumber }
        : { errorType: errorType(error) }),
    });
    return EXIT_INPUT;
  }

  await prepareRuntimeEnvironment(process.env);
  const [
    { NestFactory },
    { AppModule },
    { AppLoggerService },
    { default: lifecycleConfig },
    { default: authConfig },
    { createChatRealtimeSettings },
    { createNotificationDispatcherSettings },
  ] = await Promise.all([
    import('@nestjs/core'),
    import('../../app.module.js'),
    import('#platform/observability/logging/app-logger.service.js'),
    import('../../lifecycle/config/lifecycle.config.js'),
    import('#user/auth/config/auth.config.js'),
    import('#matching/chat/realtime/chat-realtime.config.js'),
    import('#engagement/notifications/config/notification-dispatcher.config.js'),
  ]);

  // The automatic jobs start when the application context starts, so they are checked before it: the sweeps, the
  // mail dispatcher and the chat and notification dispatchers must stay off on a restored copy until traffic opens.
  const runningJobs = [
    lifecycleConfig().sweepEnabled ? 'LIFECYCLE_SWEEP_ENABLED' : null,
    authConfig().mailDispatcherEnabled ? 'AUTH_MAIL_DISPATCHER_ENABLED' : null,
    createChatRealtimeSettings(process.env).dispatcherEnabled
      ? 'CHAT_REALTIME_DISPATCHER_ENABLED'
      : null,
    createNotificationDispatcherSettings(process.env).dispatcherEnabled
      ? 'NOTIFICATION_DISPATCHER_ENABLED'
      : null,
  ].filter((name) => name !== null);
  if (runningJobs.length > 0) {
    writeLine(process.stderr, {
      level: 'error',
      event: 'restore_replay_jobs_enabled',
      mustBeFalse: runningJobs,
    });
    return EXIT_USAGE;
  }

  const [
    { AccountDeletionService },
    { AccountSessionEndSignal },
    { RetentionSweepScheduler },
    { PrismaService },
    { createRestoreReplayDeps },
    { runRestoreReplay },
  ] = await Promise.all([
    import('#user/account-lifecycle/account-deletion/account-deletion.service.js'),
    import('#user/auth/sessions/account-session-end-signal.js'),
    import('../../lifecycle/retention-sweep.scheduler.js'),
    import('#platform/database/prisma.service.js'),
    import('./restore-replay.composition.js'),
    import('./restore-replay.js'),
  ]);

  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  try {
    app.useLogger(app.get(AppLoggerService));
    const summary = await runRestoreReplay(
      createRestoreReplayDeps({
        accountDeletion: app.get(AccountDeletionService),
        retentionSweep: app.get(RetentionSweepScheduler),
        prisma: app.get(PrismaService),
        sessionEndSignal: app.get(AccountSessionEndSignal),
        reportError: (step, error) =>
          writeLine(process.stderr, {
            level: 'error',
            event: 'restore_replay_step_failed',
            step,
            errorType: errorType(error),
          }),
      }),
      { accounts },
    );
    writeLine(process.stdout, { event: 'restore_replay_finished', ...summary });
    return summary.complete ? 0 : EXIT_INCOMPLETE;
  } finally {
    await app.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  // Only the class of an unexpected error: its message may quote a row value.
  writeLine(process.stderr, {
    level: 'error',
    event: 'restore_replay_failed',
    ...(error instanceof RuntimeEnvironmentPreparationError
      ? describeRuntimeEnvironmentPreparationFailure(error)
      : { errorType: errorType(error) }),
  });
  process.exitCode = EXIT_INCOMPLETE;
}
