import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import type { AddressHmacKey } from '@backoffice-web/e2e/support/api-server';
import { API_DIR } from './database';
import { USER_WEB_URL } from './ports';

export interface UserApi {
  /** Stops the dev server and its children (one process group, led by its PID). */
  stop(): Promise<void>;
}

/**
 * The user API dev server (`pnpm --dir apps/api dev`) on the run's schema, as its owner. Its output still reaches this
 * process's output, and also `logPath`: the stub mail sender writes the codes there (support/stub-mail.ts).
 */
export async function startUserApi(
  databaseUrl: string,
  {
    port,
    logPath,
    addressHmacKey,
    deadline = Date.now() + 180_000,
  }: { port: number; logPath: string; addressHmacKey: AddressHmacKey; deadline?: number },
): Promise<UserApi> {
  const api = spawn('pnpm', ['run', 'dev'], {
    cwd: API_DIR,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      PORT: String(port),
      // A public page right after a backoffice approval shows the new version: no reuse window of the published
      // version read (LEGAL_PUBLIC_READ_REUSE_WINDOW_MS, apps/api/src/compliance/legal/config/legal.config.ts).
      LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: '0',
      // The Auth journeys of one run sign in from one address more often than the default login burst allows
      // (AUTH_LOGIN_BURST_LIMIT, apps/api/src/user/auth/config/auth.env.ts).
      AUTH_LOGIN_BURST_LIMIT: '300',
      // The realtime socket takes the harness Web origin alone, through the same Origin check production runs
      // (apps/api/src/platform/realtime/realtime-platform.config.ts).
      REALTIME_ALLOWED_ORIGINS: USER_WEB_URL,
      // The backoffice API of the run has the same key, so an operator finds a member's code requests by address.
      AUTH_PERSISTENCE_HMAC_SECRET: addressHmacKey.secret,
      AUTH_PERSISTENCE_HMAC_KEY_VERSION: addressHmacKey.keyVersion,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const log = createWriteStream(logPath, { flags: 'a', mode: 0o600 });
  api.stdout.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk);
    log.write(chunk);
  });
  api.stderr.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk);
    log.write(chunk);
  });
  const endGroup = () => {
    if (api.pid === undefined) return false;
    try {
      return process.kill(-api.pid, 'SIGTERM');
    } catch {
      return false; // the group has already gone
    }
  };
  // An interrupted global setup leaves this call unfinished, so no caller holds `stop`: the group ends with this process.
  process.once('exit', endGroup);
  api.once('exit', () => {
    process.off('exit', endGroup);
    log.end();
  });
  const stop = async () => {
    if (api.exitCode !== null || api.signalCode !== null) return;
    const exited = new Promise((resolve) => api.once('exit', resolve));
    if (endGroup()) await exited;
  };
  try {
    while (Date.now() < deadline) {
      if (api.exitCode !== null) throw new Error(`user API exited with ${api.exitCode}`);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`);
        if (response.ok) return { stop };
      } catch {
        // not listening yet
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('user API did not become ready');
  } catch (error) {
    await stop();
    throw error;
  }
}
