import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CHAT_REALTIME_NAMESPACE } from '../../../../src/chat/realtime/chat-realtime.constants.js';
import { NOTIFICATION_REALTIME_NAMESPACE } from '../../../../src/notifications/realtime/notification-realtime.constants.js';
import {
  ARTILLERY_CHAT_REALTIME_SCENARIOS,
  ARTILLERY_REALTIME_SCENARIOS,
} from './realtime-scenarios.js';

const artilleryRoot = join(process.cwd(), 'test/stress/realtime/artillery');
const ALL_SCENARIOS = [...ARTILLERY_REALTIME_SCENARIOS, ...ARTILLERY_CHAT_REALTIME_SCENARIOS];

function readScript(fileName: string) {
  return readFileSync(join(artilleryRoot, fileName), 'utf8');
}

describe('Artillery realtime stress scripts static contract', () => {
  it('realtime scenario matrix의 모든 script가 존재한다', () => {
    for (const scenario of ALL_SCENARIOS) {
      const source = readScript(scenario.scriptFile);

      expect(source).toContain('engine: socketio');
      expect(source).toContain("processor: './processor.cjs'");
      expect(source).toContain("target: '{{ $env.STRESS_REALTIME_SOCKET_URL }}'");
    }
  });

  it('Socket.IO namespace target과 handshake auth ticket flow만 사용한다', () => {
    for (const scenario of ALL_SCENARIOS) {
      const source = readScript(scenario.scriptFile);

      expect(source).toContain("target: '{{ $env.STRESS_REALTIME_SOCKET_URL }}'");
      expect(source).toMatch(
        /ticket:\s*'\{\{ (?:realtimeTicket|\$env\.STRESS_REALTIME_TICKET) \}\}'/u,
      );
      expect(source).not.toMatch(/query:\s*.*ticket/iu);
      expect(source).not.toContain('Authorization:');
    }
  });

  it('thread subscribe/unsubscribe ack latency를 고정하고 message write는 chat realtime script에서 수행하지 않는다', () => {
    for (const scenario of ARTILLERY_CHAT_REALTIME_SCENARIOS) {
      const source = readScript(scenario.scriptFile);

      expect(source).toMatch(/chat\.thread\.subscribe|emitRealtimeSubscribe/u);
      expect(source).not.toContain("channel: 'chat.message.created'");
      expect(source).not.toContain("url: '/api/chat/messages'");
      expect(source).not.toContain("url: '/api/chat/threads/{{ threadId }}/read-marker'");
    }
  });

  it('local smoke는 pre-issued one-time ticket으로 연 연결을 유지한 뒤 끊고 chat event를 보내지 않는다', () => {
    const source = readScript('smoke.yml');

    expect(ARTILLERY_REALTIME_SCENARIOS.map(({ name }) => name)).toEqual(['smoke']);
    expect(source).toContain("ticket: '{{ $env.STRESS_REALTIME_TICKET }}'");
    expect(source.match(/function: \w+/gu)).toEqual([
      'function: holdRealtimeConnection',
      'function: recordRealtimeDisconnect',
    ]);
    // The socketio engine does not run this hook, so the smoke must not rely on it.
    expect(source).not.toContain('beforeScenario');
    expect(source).not.toContain('payload:');
    expect(source).toContain('maxVusers: 1');
  });

  it('chat thread subscribe script는 chat을 여는 승격이 다시 쓸 수 있게 구독과 해제를 그대로 담는다', () => {
    const source = readScript('thread-subscribe.yml');

    expect(source).toContain("ticket: '{{ $env.STRESS_REALTIME_TICKET }}'");
    expect(source).toContain('beforeScenario: validateRealtimeScenario');
    expect(source).toContain('function: emitRealtimeSubscribe');
    expect(source).toContain('function: emitRealtimeUnsubscribe');
    expect(source).not.toContain('payload:');
    expect(source).not.toContain('acknowledge:');
    expect(source).toContain('maxVusers: 1');
  });

  it('runner는 외부 Artillery CLI와 token artifact, target guard를 요구한다', () => {
    const source = readScript('run-artillery-scenario.mjs');

    expect(source).toContain("spawnSync('artillery', ['version']");
    expect(source).toContain('STRESS_ACTOR_TOKENS_PATH');
    expect(source).toContain('STRESS_ARTILLERY_ACTOR_CSV_PATH');
    expect(source).toContain('STRESS_REALTIME_TICKET');
    expect(source).toContain('STRESS_REALTIME_SOCKET_URL');
    expect(source).toContain('/api/realtime/tickets');
    expect(source).toContain('Only the smoke realtime scenario is executable by this runner');
    expect(source).toContain('which the API does not register while chat is closed');
    expect(source).toContain('STRESS_ALLOW_PRODUCTION');
    expect(source).toContain('STRESS_ALLOWED_HOSTS');
    expect(source).toContain('parse-artillery-summary.ts');
  });

  it('smoke를 실행하는 두 runner는 API가 등록한 알림 namespace에 연결한다', () => {
    for (const fileName of [
      'run-artillery-scenario.mjs',
      '../../docker/run-dockerized-smoke.mjs',
    ]) {
      const source = readScript(fileName);

      expect(source).toContain(`replace(/\\/$/u, '')}${NOTIFICATION_REALTIME_NAMESPACE}\``);
      expect(source).not.toContain(`replace(/\\/$/u, '')}${CHAT_REALTIME_NAMESPACE}\``);
      expect(source).not.toContain('STRESS_REALTIME_THREAD_ID');
    }
  });

  it('script와 runner는 raw secret을 console/log에 직접 출력하지 않는다', () => {
    const processor = readScript('processor.cjs');
    const runner = readScript('run-artillery-scenario.mjs');

    expect(processor).toContain('[REDACTED_STRESS_SECRET]');
    expect(runner).not.toContain('console.log(actor');
    expect(runner).not.toContain('console.error(actor');
    expect(runner).not.toContain('console.log(artifact');
  });
});
