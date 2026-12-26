import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

/**
 * The seed operators of the operations scenarios (ops e2e verification OQ-OEV2, backoffice operations
 * foundation D-BOF2) and the retention officer. `createOperators` makes them on a fresh backoffice API through its real
 * routes: the bootstrap owner registers, invites the others and grants each role through an access request it approves as
 * the only approver (OA-R9). Cross-app e2e can take the helper over or write its own on the same routes.
 */
export const OPERATOR_FIXTURES = [
  { key: 'operator-owner', role: 'OWNER', email: 'operator-owner@backoffice.test' },
  { key: 'operator-content', role: 'CONTENT_EDITOR', email: 'operator-content@backoffice.test' },
  { key: 'operator-support', role: 'SUPPORT_OPERATOR', email: 'operator-support@backoffice.test' },
  {
    key: 'operator-retention',
    role: 'RETENTION_OFFICER',
    email: 'operator-retention@backoffice.test',
  },
  // An auditor holds no operation permission.
  {
    key: 'operator-no-permission',
    role: 'AUDITOR',
    email: 'operator-no-permission@backoffice.test',
  },
] as const;
export type OperatorKey = (typeof OPERATOR_FIXTURES)[number]['key'];

export const OPERATOR_PASSWORD = 'operator seed password for e2e';
// The fixed backoffice origin and WebAuthn RP id (backoffice-api README §6).
const ORIGIN = 'http://localhost:4300';
const RP_ID = 'localhost';

export interface SeededOperator {
  readonly key: OperatorKey;
  readonly email: string;
  readonly accountId: string;
  /** A FULL session token of the operator, for API calls. */
  readonly token: string;
  /** What a browser's virtual authenticator needs to log the operator in. */
  readonly passkey: SeededPasskey;
}

/** The passkey's id as WebAuthn writes it (base64url) and its private key (PKCS#8, base64). */
export interface SeededPasskey {
  readonly credentialId: string;
  readonly privateKey: string;
}

const b64url = (bytes: Buffer) => bytes.toString('base64url');
const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();

/** The CBOR subset WebAuthn needs here: small integers, byte and text strings, maps. */
function cbor(value: number | string | Buffer | Map<number | string, unknown>): Buffer {
  const head = (major: number, length: number) =>
    length < 24
      ? Buffer.from([(major << 5) | length])
      : length < 256
        ? Buffer.from([(major << 5) | 24, length])
        : Buffer.from([(major << 5) | 25, length >> 8, length & 0xff]);
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const text = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, text.length), text]);
  }
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const entries = [...value].flatMap(([key, entry]) => [
    cbor(key),
    cbor(entry as Parameters<typeof cbor>[0]),
  ]);
  return Buffer.concat([head(5, value.size), ...entries]);
}

/** A software passkey (ES256, `none` attestation) that answers the API's WebAuthn options as a browser would. */
class SoftwarePasskey {
  private readonly credentialId = randomBytes(32);
  private readonly privateKey: KeyObject;
  private readonly publicKeyCose: Buffer;
  private signCount = 0;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: 'jwk' });
    this.publicKeyCose = cbor(
      new Map<number, number | Buffer>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, 'base64url')],
        [-3, Buffer.from(jwk.y!, 'base64url')],
      ]),
    );
  }

  exportKey(): SeededPasskey {
    return {
      credentialId: b64url(this.credentialId),
      privateKey: this.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    };
  }

  private clientData(type: 'webauthn.create' | 'webauthn.get', challenge: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  }

  private authData(flags: number, attested: Buffer = Buffer.alloc(0)): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.signCount);
    // User present and user verified.
    return Buffer.concat([sha256(RP_ID), Buffer.from([0x05 | flags]), counter, attested]);
  }

  register(options: { challenge: string }) {
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.credentialId.length);
    const authData = this.authData(
      0x40,
      Buffer.concat([Buffer.alloc(16), idLength, this.credentialId, this.publicKeyCose]),
    );
    const attestation = cbor(
      new Map<string, string | Buffer | Map<string, unknown>>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ]),
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      response: {
        clientDataJSON: b64url(this.clientData('webauthn.create', options.challenge)),
        attestationObject: b64url(attestation),
        transports: ['internal'],
      },
      clientExtensionResults: {},
    };
  }

  authenticate(options: { challenge: string }) {
    this.signCount += 1;
    const authData = this.authData(0);
    const clientData = this.clientData('webauthn.get', options.challenge);
    const signature = sign(
      'sha256',
      Buffer.concat([authData, sha256(clientData)]),
      this.privateKey,
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      response: {
        clientDataJSON: b64url(clientData),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
      },
      clientExtensionResults: {},
    };
  }
}

/** Calls the backoffice API and fails on any status other than 200. */
function client(apiUrl: string) {
  return async <T>(path: string, body?: unknown, token?: string): Promise<T> => {
    const response = await fetch(new URL(path, apiUrl), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status !== 200) {
      throw new Error(`backoffice API ${path} answered ${response.status}`);
    }
    return (await response.json()) as T;
  };
}

/**
 * Makes the seed operators on a backoffice API with no account yet. `bootstrapCode` is the first owner code
 * `startBackofficeApi` issued for `operator-owner@backoffice.test`.
 */
export async function createOperators(
  apiUrl: string,
  bootstrapCode: string,
): Promise<Record<OperatorKey, SeededOperator>> {
  const call = client(apiUrl);
  const register = async (code: string) => {
    const passkey = new SoftwarePasskey();
    const options = await call<{ challengeId: string; options: { challenge: string } }>(
      '/auth/registration/options',
      { code },
    );
    const registered = await call<{ accountId: string; session: { token: string } }>(
      '/auth/registration',
      {
        code,
        password: OPERATOR_PASSWORD,
        challengeId: options.challengeId,
        credential: passkey.register(options.options),
      },
    );
    return { passkey, accountId: registered.accountId, token: registered.session.token };
  };
  const reauthenticate = async (token: string, passkey: SoftwarePasskey) => {
    const options = await call<{ challengeId: string; options: { challenge: string } }>(
      '/auth/reauthentication/options',
      {},
      token,
    );
    await call(
      '/auth/reauthentication',
      { challengeId: options.challengeId, credential: passkey.authenticate(options.options) },
      token,
    );
  };

  const [ownerFixture, ...others] = OPERATOR_FIXTURES;
  const owner = await register(bootstrapCode);
  const seeded = {
    [ownerFixture.key]: {
      key: ownerFixture.key,
      email: ownerFixture.email,
      accountId: owner.accountId,
      token: owner.token,
      passkey: owner.passkey.exportKey(),
    },
  } as Record<OperatorKey, SeededOperator>;
  for (const fixture of others) {
    await reauthenticate(owner.token, owner.passkey);
    const invitation = await call<{ code: string }>(
      '/accounts/invitations',
      { email: fixture.email, displayName: fixture.key },
      owner.token,
    );
    const operator = await register(invitation.code);
    const request = await call<{ id: string; contentDigest: string }>(
      '/access/requests',
      { kind: 'ROLE_GRANT', targetAccountId: operator.accountId, targetRole: fixture.role },
      owner.token,
    );
    // The bootstrap owner is the only approver, so each grant is a self approval with a reason (OA-R9).
    await call(
      `/access/requests/${request.id}/approve`,
      { contentDigest: request.contentDigest, reason: 'e2e seed operator' },
      owner.token,
    );
    seeded[fixture.key] = {
      key: fixture.key,
      email: fixture.email,
      accountId: operator.accountId,
      token: operator.token,
      passkey: operator.passkey.exportKey(),
    };
  }
  return seeded;
}
