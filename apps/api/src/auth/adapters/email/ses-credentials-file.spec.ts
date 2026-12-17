import { describe, expect, it } from 'vitest';
import { SesCredentialsFileError, sesCredentialsFromFile } from './ses-credentials-file.js';

const now = new Date('2026-12-17T10:00:00.000Z');
const valid = {
  Version: 1,
  AccessKeyId: 'ASIAEXAMPLE0000000001',
  SecretAccessKey: 'secret-value',
  SessionToken: 'session-token',
  Expiration: '2026-12-17T11:00:00Z',
};

function provider(content: string | Error) {
  return sesCredentialsFromFile('/run/aws/dormduri-api-ses/credentials.json', {
    now: () => now,
    read: () => (content instanceof Error ? Promise.reject(content) : Promise.resolve(content)),
  });
}

async function failure(content: string | Error) {
  try {
    await provider(content)();
  } catch (error) {
    return error as SesCredentialsFileError;
  }
  throw new Error('expected a credential file failure');
}

describe('sesCredentialsFromFile', () => {
  it('reads the credential_process shaped file the host refresher writes, with its expiration', async () => {
    await expect(provider(JSON.stringify(valid))()).resolves.toEqual({
      accessKeyId: valid.AccessKeyId,
      secretAccessKey: valid.SecretAccessKey,
      sessionToken: valid.SessionToken,
      expiration: new Date(valid.Expiration),
    });
  });

  it('reads the file again on every call, so a refreshed file is picked up', async () => {
    let content = JSON.stringify(valid);
    const read = sesCredentialsFromFile('/x', {
      now: () => now,
      read: () => Promise.resolve(content),
    });
    await read();
    content = JSON.stringify({ ...valid, AccessKeyId: 'ASIAEXAMPLE0000000002' });
    await expect(read()).resolves.toMatchObject({ accessKeyId: 'ASIAEXAMPLE0000000002' });
  });

  it.each([
    ['missing', Object.assign(new Error('ENOENT: /x'), { code: 'ENOENT' })],
    ['unreadable', Object.assign(new Error('EACCES: /x'), { code: 'EACCES' })],
    ['malformed', 'not json'],
    ['malformed', JSON.stringify({ ...valid, Version: 2 })],
    ['malformed', JSON.stringify({ ...valid, SessionToken: '' })],
    ['malformed', JSON.stringify({ ...valid, Expiration: 'later' })],
    ['expired', JSON.stringify({ ...valid, Expiration: '2026-12-17T09:59:59Z' })],
  ] as const)('fails as %s without any credential value in the error', async (reason, content) => {
    const error = await failure(content);

    expect(error).toBeInstanceOf(SesCredentialsFileError);
    expect(error.name).toBe('SesCredentialsFileError');
    expect(error.reason).toBe(reason);
    expect(error.message).not.toMatch(/ASIA|secret-value|session-token|\/x/u);
  });
});
