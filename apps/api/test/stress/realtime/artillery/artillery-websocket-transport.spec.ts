import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ARTILLERY_CHAT_REALTIME_SCENARIOS,
  ARTILLERY_REALTIME_SCENARIOS,
} from './realtime-scenarios.js';

const artilleryRoot = join(process.cwd(), 'test/stress/realtime/artillery');

describe('Artillery realtime transport contract', () => {
  it('opens Socket.IO with the websocket transport the API accepts', () => {
    for (const scenario of [
      ...ARTILLERY_REALTIME_SCENARIOS,
      ...ARTILLERY_CHAT_REALTIME_SCENARIOS,
    ]) {
      const source = readFileSync(join(artilleryRoot, scenario.scriptFile), 'utf8');

      expect(source).toMatch(/^ {2}socketio:\n(?: {4}.*\n)*? {4}transports: \['websocket'\]$/mu);
      expect(source).not.toContain('polling');
    }
  });
});
