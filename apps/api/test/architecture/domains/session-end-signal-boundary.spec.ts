import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Every write that may end a session or restrict an account tells the other instances in the same transaction, so
// they close the open realtime connections (authentication AU-R163). This guard finds those writes in the source; a
// write that ends no open connection is listed below with its reason.

const apiRoot = process.cwd();
const sourceRoot = join(apiRoot, 'src');
const repositoryRoot = join(apiRoot, '..', '..');
/** The account library ends the sessions of a member for an operator (AU-R155). */
const librarySourceRoot = join(repositoryRoot, 'packages', 'account', 'data-access', 'src');
const sqlRoot = join(repositoryRoot, 'packages', 'database', 'prisma', 'sql');

const MODEL_WRITES = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);
/** The account columns a session's standing reads; `authSessions` is the relation a nested write goes through. */
const ACCOUNT_STANDING_FIELDS = new Set(['status', 'suspendedUntil', 'deletedAt', 'authSessions']);
const SQL_WRITE =
  /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:ONLY\s+)?(?:"?\w+"?\.)?"?(AuthSession|UserAccount)\b"?/iu;

const EXEMPT: ReadonlyArray<{ readonly at: string; readonly reason: string }> = [
  {
    at: 'src/user/auth/sessions/auth-session.repository.ts#createSessionWithClient',
    reason: 'a new session has no open connection yet',
  },
  {
    at: 'src/user/auth/sessions/auth-session.repository.ts#confirmRenewal',
    reason: 'it stores the first use of renewed tokens, so no session ends',
  },
  {
    at: 'src/user/auth/sessions/session-reconsent.ts#clearSessionReconsentMarks',
    reason: 'the member consented, so no session ends',
  },
  {
    at: 'src/user/account-lifecycle/account-deletion/account-deletion.repository.ts#markAccountDeletedTx',
    reason:
      'the same transaction ends every session through revokeActiveAuthSessionsForDeletedUserTx, which sends the signal',
  },
  {
    at: 'src/user/account-lifecycle/retention/auth-security-record-archive.handler.ts#moveSessionsTx',
    reason: 'it deletes sessions of an account whose deletion already ended them',
  },
  {
    at: 'prisma/sql/pruneExpiredAuthSessions.sql',
    reason: 'an expired session closed its connections at its expiry',
  },
  {
    at: 'prisma/sql/disposeEndedUserAccounts.sql',
    reason: 'the withdrawal three years earlier ended every session of the account',
  },
];

interface StandingWrite {
  /** `path#function` in TypeScript, the path of a SQL asset. */
  readonly at: string;
  readonly signalled: boolean;
}

function walk(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function posix(path: string) {
  return path.split(sep).join('/');
}

function functionName(node: ts.Node): string | null {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if (
    (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isAccessor(node)) &&
    node.name
  ) {
    return node.name.getText();
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const holder = node.parent;
    if (
      (ts.isVariableDeclaration(holder) ||
        ts.isPropertyAssignment(holder) ||
        ts.isPropertyDeclaration(holder)) &&
      ts.isSourceFile(topOf(holder))
    ) {
      return holder.name.getText();
    }
  }
  return null;
}

/** The nearest function-like ancestor above a holder, or the file; a callback inside a function belongs to it. */
function topOf(node: ts.Node): ts.Node {
  let current = node.parent;
  while (!ts.isSourceFile(current) && !ts.isFunctionLike(current)) current = current.parent;
  return current;
}

function enclosingFunction(node: ts.Node): { name: string; body: ts.Node } {
  for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
    const name = functionName(current);
    if (name) return { name, body: current };
  }
  return { name: '(module)', body: node.getSourceFile() };
}

function memberName(node: ts.Expression): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return null;
}

/** Whether an account write may change the standing; data that is not written out here counts, so it fails closed. */
function changesAccountStanding(method: string, args: ts.NodeArray<ts.Expression>): boolean {
  if (method.startsWith('delete')) return true;
  const input = args[0];
  if (!input || !ts.isObjectLiteralExpression(input)) return true;
  return input.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) return true;
    const name = property.name?.getText();
    if (name !== 'data' && name !== 'create' && name !== 'update') return false;
    if (!ts.isPropertyAssignment(property) || !ts.isObjectLiteralExpression(property.initializer)) {
      return true;
    }
    return property.initializer.properties.some(
      (field) =>
        ts.isSpreadAssignment(field) ||
        ACCOUNT_STANDING_FIELDS.has((field.name?.getText() ?? '').replace(/['"]/gu, '')),
    );
  });
}

/** Whether the function sends the signal with the client that writes. */
function sendsSignal(body: ts.Node, client: string): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression } = node.expression;
      const sends =
        name.text === 'signalSessionEnd' ||
        (name.text === 'send' && /(?:^|\.)sessionEndSignal$/u.test(expression.getText()));
      if (sends && node.arguments[0]?.getText() === client) found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

function standingWritesIn(path: string, source: string): StandingWrite[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const writes: StandingWrite[] = [];
  const add = (node: ts.Node, client: string | null) => {
    const { name, body } = enclosingFunction(node);
    writes.push({
      at: `${path}#${name}`,
      signalled: client !== null && sendsSignal(body, client),
    });
  };
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const method = memberName(node.expression);
      const model =
        ts.isPropertyAccessExpression(node.expression) ||
        ts.isElementAccessExpression(node.expression)
          ? node.expression.expression
          : null;
      const modelName = model && memberName(model);
      if (method && MODEL_WRITES.has(method) && model && modelName) {
        const ends =
          modelName === 'authSession' ||
          (modelName === 'userAccount' && changesAccountStanding(method, node.arguments));
        const client = (model as ts.PropertyAccessExpression | ts.ElementAccessExpression)
          .expression;
        if (ends) add(node, client.getText());
      }
    }
    if (
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      SQL_WRITE.test(node.getText())
    ) {
      add(node, null);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return writes;
}

function standingWritesInSql(path: string, sql: string): StandingWrite[] {
  const statements = sql.replace(/--.*$/gmu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
  return SQL_WRITE.test(statements) ? [{ at: path, signalled: false }] : [];
}

function productionWrites(): StandingWrite[] {
  const sources = walk(sourceRoot).map((path) => ({ path, at: posix(relative(apiRoot, path)) }));
  const library = walk(librarySourceRoot).map((path) => ({
    path,
    at: posix(relative(repositoryRoot, path)),
  }));
  const assets = walk(sqlRoot).map((path) => ({
    path,
    at: `prisma/sql/${posix(relative(sqlRoot, path))}`,
  }));
  return [...sources, ...library, ...assets].flatMap(({ path, at }) => {
    if (at.endsWith('.sql')) return standingWritesInSql(at, readFileSync(path, 'utf8'));
    if (!at.endsWith('.ts') || at.endsWith('.spec.ts') || at.includes('/test-support/')) return [];
    return standingWritesIn(at, readFileSync(path, 'utf8'));
  });
}

describe('session end signal boundary', () => {
  const writes = productionWrites();

  it('sends the signal with the writing client wherever a session ends or an account is restricted', () => {
    const exempt = new Set(EXEMPT.map(({ at }) => at));

    expect(writes.filter(({ signalled }) => signalled).length).toBeGreaterThan(0);
    expect(
      writes.filter(({ at, signalled }) => !signalled && !exempt.has(at)).map(({ at }) => at),
    ).toEqual([]);
  });

  it('reads the account library too', () => {
    expect(writes).toContainEqual({
      at: 'packages/account/data-access/src/session-end.ts#endMemberSessions',
      signalled: true,
    });
  });

  it('keeps only exemptions that point at a write without the signal', () => {
    const silent = new Set(writes.filter(({ signalled }) => !signalled).map(({ at }) => at));

    expect(EXEMPT.map(({ at }) => at).filter((at) => !silent.has(at))).toEqual([]);
    expect(new Set(EXEMPT.map(({ at }) => at)).size).toBe(EXEMPT.length);
  });

  it.each([
    ['a revoke', 'await tx.authSession.updateMany({ where, data: { revokedAt } });'],
    ['a delete', 'await this.prisma.authSession.deleteMany({ where });'],
    ['a write through an element access', "await tx['authSession']['update']({ where, data });"],
    ['a suspension', "await tx.userAccount.update({ where, data: { status: 'SUSPENDED' } });"],
    ['an end time', 'await tx.userAccount.updateMany({ where, data: { suspendedUntil } });'],
    ['account data written elsewhere', 'await tx.userAccount.update({ where, data });'],
    ['an account delete', 'await tx.userAccount.delete({ where });'],
    [
      'a nested session write',
      'await tx.userAccount.update({ where, data: { authSessions: { deleteMany: {} } } });',
    ],
    ['raw SQL', 'await tx.$executeRaw`UPDATE "UserAccount" SET "status" = ${status}`;'],
    [
      'a signal on another client',
      'await tx.authSession.updateMany({ where, data }); await this.sessionEndSignal.send(this.prisma, ids);',
    ],
  ])('finds %s that sends no signal', (_, statement) => {
    const source = `class Owner { async end(tx) { ${statement} } }`;

    expect(standingWritesIn('src/owner.ts', source)).toEqual([
      { at: 'src/owner.ts#end', signalled: false },
    ]);
  });

  it('accepts a signal on the writing client, also from the callback of a transaction', () => {
    const source = `
      export async function end(deps, ids) {
        return deps.prisma.$transaction(async (tx) => {
          await tx.authSession.updateMany({ where: { id: { in: ids } }, data: { revokedAt } });
          await deps.sessionEndSignal.send(tx, ids);
        });
      }
    `;

    expect(standingWritesIn('src/owner.ts', source)).toEqual([
      { at: 'src/owner.ts#end', signalled: true },
    ]);
  });

  it('leaves reads and account writes that keep the standing alone, and reads SQL without its comments', () => {
    const source = `
      export async function read(tx) {
        await tx.authSession.findMany({ where });
        await tx.userAccount.update({ where, data: { emailVerifiedAt } });
      }
    `;

    expect(standingWritesIn('src/owner.ts', source)).toEqual([]);
    expect(standingWritesInSql('a.sql', '-- DELETE FROM "AuthSession"\nSELECT 1')).toEqual([]);
    expect(standingWritesInSql('a.sql', 'DELETE FROM "AuthSession" s')).toHaveLength(1);
  });
});
