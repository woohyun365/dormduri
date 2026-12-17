import { describe, expect, it } from 'vitest';
import { createSesEmailClient } from './ses-email-sender.service.js';

describe('createSesEmailClient', () => {
  it('signs with the credential file when one is configured, not the default provider chain', async () => {
    const client = createSesEmailClient(
      { region: 'ap-northeast-2', credentialsFile: '/run/aws/dormduri-api-ses/credentials.json' },
      {
        read: () =>
          Promise.resolve(
            JSON.stringify({
              Version: 1,
              AccessKeyId: 'ASIAEXAMPLE0000000001',
              SecretAccessKey: 'secret-value',
              SessionToken: 'session-token',
              Expiration: '2999-01-01T00:00:00Z',
            }),
          ),
      },
    );

    await expect(client.config.credentials()).resolves.toMatchObject({
      accessKeyId: 'ASIAEXAMPLE0000000001',
      sessionToken: 'session-token',
    });
    await expect(client.config.region()).resolves.toBe('ap-northeast-2');
  });

  it.each([
    ['two minutes', 2 * 60_000, 3],
    ['one hour', 60 * 60_000, 1],
  ] as const)(
    'with a credential that expires in %s, reads the file again on use only inside the SDK refresh window',
    async (_label, lifetimeMs, expectedReads) => {
      let reads = 0;
      const client = createSesEmailClient(
        { region: 'ap-northeast-2', credentialsFile: '/run/aws/dormduri-api-ses/credentials.json' },
        {
          read: () => {
            reads += 1;
            return Promise.resolve(
              JSON.stringify({
                Version: 1,
                AccessKeyId: `ASIAEXAMPLE000000000${reads}`,
                SecretAccessKey: 'secret-value',
                SessionToken: 'session-token',
                Expiration: new Date(Date.now() + lifetimeMs).toISOString(),
              }),
            );
          },
        },
      );

      await client.config.credentials();
      await client.config.credentials();
      // Inside the SDK's five-minute refresh window every use reads the file anew (the first use reads twice); the
      // host refresher keeps at least 45 minutes left, so in production one read serves until the next refresh.
      expect(reads).toBe(expectedReads);
    },
  );
});
