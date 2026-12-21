import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createConnection } from 'node:net';
import { API_DIR } from './database';
import { USER_WEB_URL } from './ports';

/** Fails when something already listens on the port: a server left from another run would answer for this one. */
export async function assertPortFree(port: number): Promise<void> {
  const inUse = await new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
  if (inUse) throw new Error(`port ${port} is in use; stop that server before the cross-app e2e`);
}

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
    deadline = Date.now() + 180_000,
  }: { port: number; logPath: string; deadline?: number },
): Promise<UserApi> {
  const api = spawn('pnpm', ['run', 'dev'], {
    cwd: API_DIR,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      PORT: String(port),
      // A public page right after a backoffice approval shows the new version: no reuse window of the published
      // version read (LEGAL_PUBLIC_READ_REUSE_WINDOW_MS, apps/api/src/legal/config/legal.config.ts).
      LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: '0',
      // The Auth journeys of one run sign in from one address more often than the default login burst allows
      // (AUTH_LOGIN_BURST_LIMIT, apps/api/src/auth/config/auth.env.ts).
      AUTH_LOGIN_BURST_LIMIT: '300',
      // The realtime socket takes the harness Web origin alone, through the same Origin check production runs
      // (apps/api/src/realtime/realtime-platform.config.ts).
      REALTIME_ALLOWED_ORIGINS: USER_WEB_URL,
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
  api.once('exit', () => log.end());
  const stop = async () => {
    if (api.exitCode !== null || api.signalCode !== null || api.pid === undefined) return;
    const exited = new Promise((resolve) => api.once('exit', resolve));
    try {
      process.kill(-api.pid, 'SIGTERM');
    } catch {
      return; // the group has already gone
    }
    await exited;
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
