import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activeAuditor,
  operationsReaderSession,
  operationsOverviewQuiet,
} from '@/ui/__stories__/fixtures';

// The home's operations summary with the page read faked: only a session with `admin:operations:read` reads it, and a
// read the home cannot use leaves its card saying so instead of failing the whole console.
const fakes = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('./backoffice-read', () => ({ readBackoffice: fakes.read }));

const { readOperationsOverview } = await import('./operations-overview');
const { BackofficeUnavailableError } = await import('./session');

afterEach(() => {
  fakes.read.mockReset();
});

describe('readOperationsOverview', () => {
  it('reads nothing without the operations read permission', async () => {
    await expect(readOperationsOverview(activeAuditor.session)).resolves.toBeNull();
    expect(fakes.read).not.toHaveBeenCalled();
  });

  it('returns the overview the API gave for a session with the permission', async () => {
    fakes.read.mockResolvedValueOnce({ kind: 'ok', data: operationsOverviewQuiet });
    await expect(readOperationsOverview(operationsReaderSession)).resolves.toBe(
      operationsOverviewQuiet,
    );
    const [path, , query] = fakes.read.mock.calls[0]!;
    expect(path).toBe('/operations/overview');
    expect(query).toBeUndefined();
  });

  it('says unavailable for a refusal or a read the home cannot use', async () => {
    fakes.read.mockResolvedValueOnce({ kind: 'forbidden' });
    await expect(readOperationsOverview(operationsReaderSession)).resolves.toBe('unavailable');
    fakes.read.mockRejectedValueOnce(new BackofficeUnavailableError());
    await expect(readOperationsOverview(operationsReaderSession)).resolves.toBe('unavailable');
  });

  it('lets an ended session go to the login as every page read does', async () => {
    fakes.read.mockRejectedValueOnce(new Error('redirect /login?ended=expired'));
    await expect(readOperationsOverview(operationsReaderSession)).rejects.toThrow(
      'redirect /login?ended=expired',
    );
  });
});
