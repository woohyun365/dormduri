import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// A poor connection has one notice and one way of asking again (fe.state.quiet-retry): the root layout draws the notice for
// every page, a page reads through usePageRead, and no page has a loop or a notice of its own.
const webSrc = join(process.cwd(), 'src');
const aside = /(?:^|\/)__(?:stories|tests)__\/|\.test\.tsx?$/;
const files = readdirSync(webSrc, { recursive: true, encoding: 'utf8' })
  .map((file) => relative(webSrc, join(webSrc, file)).replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file) && !aside.test(file));
const users = (what: RegExp) =>
  files.filter((file) => what.test(readFileSync(join(webSrc, file), 'utf8'))).sort();
/** What runs in the browser for a page: not the BFF and the server's own reads, nor /main, which keeps its own screen. */
const pageFiles = files
  .filter(
    (file) => !/^(?:app|main|test)\/|(?:^|\/)(?:server|test-support)\/|\.server\.ts$/.test(file),
  )
  .sort();
const isApi = (file: string) => /(?:^|\/)api\//.test(file);
const codeOf = (file: string) =>
  readFileSync(join(webSrc, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

/** The calls of the api modules a page can end with itself (they take its `signal`): what it may read without a press. */
function readsOfTheApis(): string[] {
  return pageFiles
    .filter((file) => isApi(file) || file === 'realtime/realtimeApi.ts')
    .flatMap((file) =>
      codeOf(file)
        .split(/^export const (?=\w+Api = \{)/m)
        .slice(1)
        .flatMap((api) =>
          [...api.matchAll(/^ {2}(?:async )?(\w+)(?:: (?:async )?)?\(([^)]*)\)/gm)]
            .filter(([, , takes]) => /\bsignal\b/.test(takes ?? ''))
            .map(([, call]) => `${/^\w+/.exec(api)![0]}.${call}`),
        ),
    );
}

/** Each place that calls one of them instead of handing it to the retry: `usePageRead(api.read)` or a read that takes its signal. */
function readsOutsideTheRetry(): string[] {
  const reads = readsOfTheApis().map((read) => read.replace('.', '\\s*\\.'));
  const calls = new RegExp(`\\b(?:${reads.join('|')})\\(`, 'g');
  return pageFiles
    .flatMap((file) => {
      const code = codeOf(file);
      const seen = new Map<string, number>();
      return [...code.matchAll(calls)]
        .filter(({ index }) => !/\(signal: AbortSignal\) =>\s*$/.test(code.slice(0, index)))
        .map(([written]) => {
          const call = written.replace(/\s+/, '');
          const times = (seen.get(call) ?? 0) + 1;
          seen.set(call, times);
          return `${file}: ${call.slice(0, -1)}${times > 1 ? ` (${times})` : ''}`;
        });
    })
    .sort();
}
const importOf = (module: string) => new RegExp(`from '(?:@/|[./]+/)(?:[^']+/)?${module}'`);

describe('the quiet retry', () => {
  it('has its notice in the root layout alone', () => {
    expect(users(importOf('ConnectionWatch'))).toEqual(['app/layout.tsx']);
    expect(users(/from '@\/screens\/ui\/connection'/)).toEqual(['connection/ConnectionWatch.tsx']);
  });

  it('runs for reads and the session check alone', () => {
    expect(users(importOf('untilConnected'))).toEqual([
      'auth/api/session-check.ts',
      'connection/ConnectionWatch.tsx',
      'connection/readUntilReached.ts',
    ]);
    expect(users(importOf('readUntilReached'))).toEqual([
      'auth/flows/reconsent/ReconsentPageClient.tsx',
      'hooks/usePageRead.ts',
      'legal/api/legal-documents-bundle.api.ts',
      'safety/hooks/useSeasonRecords.ts',
    ]);
  });

  // A page that reads by itself any other way shows a lost connection as its own failure and does not go on once it is
  // back. A new line here says why that read may.
  it('is passed by for these reads alone', () => {
    const pressed = 'the member pressed for it, and the failure stands where they pressed';
    const handed = 'usePageRead reads it, through the function around it';
    const unseen = 'the page shows no failure for it';
    const reads = {
      'auth/api/session-check.ts: authApi.resolveSession': 'untilConnected asks it again',
      'notices/NoticesPageClient.tsx: noticesApi.list': pressed,
      'notices/noticeReads.ts: noticesApi.list': handed,
      'notices/shown/shownNotices.ts: noticesApi.banner': unseen,
      'notices/shown/shownNotices.ts: noticesApi.close': unseen,
      'notices/shown/shownNotices.ts: noticesApi.closed': unseen,
      'notices/shown/shownNotices.ts: noticesApi.notice': unseen,
      'notifications/hooks/useInboxList.ts: notificationsApi.list': pressed,
      // Read again behind the page, which keeps what it shows.
      'notifications/hooks/useInboxList.ts: notificationsApi.list (2)': unseen,
      'realtime/realtimeConnection.ts: realtimeApi.takeTicket': unseen,
      'safety/hooks/useAppealedRecord.ts: safetyApi.measure': handed,
      'safety/hooks/useAppealedRecord.ts: safetyApi.report': handed,
      // The season's first records go through readUntilReached; the next ones are pressed for.
      'safety/hooks/useSeasonRecords.ts: safetyApi.endedMeasures': pressed,
      'safety/hooks/useSeasonRecords.ts: safetyApi.endedMeasures (2)': pressed,
      'safety/hooks/useSeasonRecords.ts: safetyApi.endedReports': pressed,
      'safety/hooks/useSeasonRecords.ts: safetyApi.endedReports (2)': pressed,
      'settings/CorrectionPageClient.tsx: currentUserApi.read': pressed,
      'settings/NicknamePageClient.tsx: currentUserApi.read': pressed,
      'settings/RecoveryEmailPageClient.tsx: accountApi.readRecoveryEmail': pressed,
      'support/InquiryDetailPageClient.tsx: supportApi.inquiry': pressed,
      'support/NewInquiryPageClient.tsx: safetyApi.measure': pressed,
    };
    expect(readsOutsideTheRetry()).toEqual(Object.keys(reads).sort());
  });

  it('is passed by for no request made outside an api object', () => {
    const asks = /(?<![\w.])(?:fetch\)?|requestJson(?:<[^(]+>)?|signedInRequest)\(/;
    const makesOne = (file: string) =>
      asks.test(codeOf(file)) && !/^export const \w+Api = \{/m.test(codeOf(file));
    expect(pageFiles.filter(makesOne)).toEqual([
      // What the api objects are made of.
      'auth/api/request-json.ts',
      'auth/api/signed-in-request.ts',
      // The server's read of a legal page.
      'legal/api/legal-document.api.ts',
      // The signup documents, read through readUntilReached; its other read is the BFF's.
      'legal/api/legal-documents-bundle.api.ts',
      // Counts a step of a visitor who is not logged in: the page shows nothing of it.
      'observability/entry/entry-signal.client.ts',
      // Counts a step of a journey: the page shows nothing of it.
      'observability/journey/journey-signal.client.ts',
    ]);
  });
});
