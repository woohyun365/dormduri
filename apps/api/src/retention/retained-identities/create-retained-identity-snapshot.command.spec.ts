import { describe, expect, it, vi } from 'vitest';
import { createRetainedIdentitySnapshotTx } from './create-retained-identity-snapshot.command.js';

// Fixed vectors: HMAC-SHA256 with the key 32 × 0x07 over the purpose prefix and the value. A keyless SHA-256 of the
// normalized email ('2159da26…') or of the user id and deletion time is not accepted.
const HMAC_KEY = { keyVersion: 'hmac-test-v1', key: Buffer.alloc(32, 7) };
const EMAIL_HASH_VECTOR = '81fc81970e4b057885e0637977458d8f4e94d07ce53f0f941071aacfff580753';
const ACTOR_KEY_VECTOR = 'e6856affdf7ad5e09ea8341b';

describe('createRetainedIdentitySnapshotTx', () => {
  it('emailHash와 anonymizedActorKey를 식별 HMAC key로 만들고 email은 계정 contract 규칙으로 정규화한다', async () => {
    const tx = makeSnapshotTx();

    await createRetainedIdentitySnapshotTx(
      tx as never,
      { userId: 'user-hmac', deletedAt: new Date('2026-05-12T00:00:00.000Z') },
      { identityHmacKey: HMAC_KEY, identifierSealKey: null },
    );

    const upsert = tx.retainedIdentity.upsert.mock.calls[0]?.[0] as {
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    };
    expect(upsert.create).toMatchObject({
      emailHash: EMAIL_HASH_VECTOR,
      anonymizedActorKey: ACTOR_KEY_VECTOR,
    });
    expect(upsert.update).toMatchObject({ emailHash: EMAIL_HASH_VECTOR });
  });
});

function makeSnapshotTx() {
  return {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'user-hmac',
        email: ' Retained.User@Kangwon.AC.KR ',
        emailNormalized: 'retained.user@kangwon.ac.kr',
        deletedAt: null,
      }),
    },
    retainedIdentity: {
      findFirst: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({ id: 'retained-identity-hmac' }),
      update: vi.fn().mockResolvedValue({}),
    },
    retentionCase: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'retention-case-hmac' }),
    },
    retainedIdentityHold: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'retained-identity-hmac' }]),
  };
}
