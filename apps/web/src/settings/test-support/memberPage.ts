import { vi } from 'vitest';

type Reply = { readonly status: number; readonly body: unknown };

export const ok = (body: unknown): Reply => ({ status: 200, body });
export const refused = (status: number, code: string): Reply => ({ status, body: { code } });
/** A request that does not reach the BFF. */
export const offline = 'offline' as const;

/**
 * The BFF for a controller test: each call (`GET /api/users/me`) takes the next reply of its own list, and the calls made
 * so far can be read back with their bodies.
 */
export function stubBff(byCall: Record<string, (Reply | typeof offline | Promise<Reply>)[]>) {
  const calls: { call: string; body?: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const call = `${init.method ?? 'GET'} ${path}`;
      calls.push(
        typeof init.body === 'string' ? { call, body: JSON.parse(init.body) as unknown } : { call },
      );
      const next = byCall[call]?.shift();
      if (next === undefined) throw new Error(`no reply left for ${call}`);
      if (next === offline) throw new TypeError(offline);
      const { status, body } = await next;
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}
