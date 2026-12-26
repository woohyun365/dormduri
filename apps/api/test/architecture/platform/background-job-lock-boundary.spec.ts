import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sourceRoot = join(process.cwd(), 'src');
const sources = new Map(
  readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.spec.ts'))
    .map((path) => [path, readFileSync(join(sourceRoot, path), 'utf8')]),
);

function filesWith(pattern: RegExp) {
  return [...sources].flatMap(([path, source]) => (pattern.test(source) ? [path] : [])).sort();
}

/** The jobs that change shared data: only the API that holds the background job lock may run them. */
const LOCKED_JOBS = [
  'user/auth/mail/auth-mail-dispatcher.service.ts',
  'matching/chat/realtime/chat-realtime-dispatcher.service.ts',
  'app/lifecycle/lifecycle-sweep.service.ts',
  'app/lifecycle/retention-sweep.scheduler.ts',
  'engagement/notifications/mail/notification-mail-dispatcher.service.ts',
  'engagement/notifications/outbox/notification-dispatcher.service.ts',
];

/** Repeated work that concerns this process only, so every API runs it. */
const EVERY_INSTANCE_TIMERS = [
  // This API's own tries for the lock and its hold-off after a hand-over.
  'platform/background-jobs/background-job-lock.service.ts',
  // Gauges of the database for whichever API answers the scrape.
  'platform/database/database-table-stats.service.ts',
  // The connections this API holds.
  'platform/realtime/lifetime/realtime-connection-lifetime.service.ts',
  // The ping of this API's own LISTEN connection.
  'platform/realtime/listen/realtime-listen-connection.service.ts',
];

describe('background job lock boundary', () => {
  it('knows every repeated timer, so a new job says whether two APIs may run it at once', () => {
    // A `setTimeout` kept in a field can arm itself again; one kept in a local variable ends with its call.
    expect(
      filesWith(
        /\bsetInterval\(|new CronJob\(|@(?:Cron|Interval)\(|this\.#?\w+ \??\??=\s*setTimeout\(/u,
      ),
    ).toEqual([...LOCKED_JOBS, ...EVERY_INSTANCE_TIMERS].sort());
  });

  it('takes the process signals in one place, so the hand-over signal never ends the API', () => {
    expect(filesWith(/enableShutdownHooks\(|process\.on\(\s*(?:'SIG|HAND_OVER)/u)).toEqual([
      'platform/background-jobs/hand-over-signal.ts',
    ]);
    expect(sources.get('main.ts')).toContain(
      'listenToProcessSignals(app, app.get(BackgroundJobLockService));',
    );
  });

  it('passes the lock to each job that changes shared data', () => {
    for (const path of LOCKED_JOBS) {
      expect(sources.get(path), path).toContain('this.jobLock.join(');
      expect(sources.get(path), path).toMatch(
        /runBackgroundJobTick\(\s*this\.backgroundJobMetrics,\s*this\.jobLock,|new ScheduledSweepGate\([^)]*this\.jobLock\)/u,
      );
    }
    expect(filesWith(/^\s*'every-instance',$/mu)).toEqual([
      'platform/database/database-table-stats.service.ts',
    ]);
  });
});
