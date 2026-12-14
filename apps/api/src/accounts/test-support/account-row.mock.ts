import { vi } from 'vitest';

// Unit spec support for the account readers (D-ADB2): the account row nests the profile basics (gender, campus) and
// the password credential, and carries kind and status, so a flat user seed becomes the row shape the readers select.
// A seed that sets profileBasics or passwordCredential itself keeps it (null reads as a missing row).
type AccountSeed = {
  id?: string;
  gender?: unknown;
  campus?: unknown;
  passwordHash?: string | null;
  deletedAt?: Date | null;
  kind?: string;
  status?: string;
  suspendedUntil?: Date | null;
};

export function toAccountRow<T extends AccountSeed>(seed: T) {
  const { gender, campus, passwordHash, ...rest } = seed;
  return {
    deletedAt: null,
    kind: 'MEMBER',
    status: 'ACTIVE',
    suspendedUntil: null,
    ...(passwordHash === undefined
      ? {}
      : { passwordCredential: passwordHash === null ? null : { passwordHash } }),
    profileBasics: { gender, campus },
    ...rest,
  };
}

type AccountRow = ReturnType<typeof toAccountRow>;
type AccountWhere = { id: string; deletedAt?: null; kind?: string };

function matchesAccountWhere(row: AccountRow, where: AccountWhere): boolean {
  for (const [key, value] of Object.entries(where)) {
    if (key === 'id') {
      continue;
    }
    if (key !== 'deletedAt' && key !== 'kind') {
      throw new Error(`account row mock does not filter on ${key}`);
    }
    if ((row as Record<string, unknown>)[key] !== value) {
      return false;
    }
  }
  return true;
}

// A userAccount delegate whose findUnique and findFirst both read the seed for the requested id; findFirst applies
// the active member condition (deletedAt null, kind) the way the database would.
export function accountDelegateMock(seedFor: (id: string) => AccountSeed | null | undefined) {
  const seeds = vi.fn(seedFor);
  const rowFor = (id: string) => {
    const seed = seeds(id);
    return seed ? toAccountRow(seed) : null;
  };
  return {
    seeds,
    findUnique: vi.fn(({ where }: { where: { id: string } }) => Promise.resolve(rowFor(where.id))),
    findFirst: vi.fn(({ where }: { where: AccountWhere }) => {
      const row = rowFor(where.id);
      return Promise.resolve(row && matchesAccountWhere(row, where) ? row : null);
    }),
  };
}

// A delegate method that returns what the seed mock returns (one seed, a list or null) as account rows, so a spec
// keeps setting flat seeds while the method sees the row shape. The returned method records its own calls.
export function accountRowsFrom<A extends unknown[]>(seedMock: (...args: A) => unknown) {
  return vi.fn(async (...args: A) => {
    const value = (await seedMock(...args)) as AccountSeed | AccountSeed[] | null | undefined;
    if (Array.isArray(value)) {
      return value.map((seed) => toAccountRow(seed));
    }
    return value ? toAccountRow(value) : null;
  });
}

// One delegate method in the row shape with its seed mock attached: a spec sets `method.seed` to flat user seeds.
export function accountRowMethodMock() {
  const seed = vi.fn();
  return Object.assign(accountRowsFrom(seed), { seed });
}
