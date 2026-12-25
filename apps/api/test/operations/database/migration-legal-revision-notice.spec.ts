import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationViews } from '#api-test/support/database/role-grant-inputs.js';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(
  CURRENT_DIR,
  '../../../../../packages/database/prisma/migrations',
);

const normalize = (sql: string) => sql.replace(/\s+/gu, ' ');

function readLegalRevisionNoticeMigration(): string {
  const directories = readdirSync(MIGRATIONS_DIR).filter((name) =>
    /^\d{14}_legal_revision_notice$/u.test(name),
  );
  expect(directories, 'one legal revision notice migration').toHaveLength(1);
  return normalize(
    readFileSync(path.join(MIGRATIONS_DIR, directories[0]!, 'migration.sql'), 'utf8'),
  );
}

describe('legal revision notice migration', () => {
  it('auth 메일 종류에 개정 안내를 더하고 같은 migration에서 그 값을 쓰지 않는다', () => {
    const sql = readLegalRevisionNoticeMigration();

    expect(sql).toContain(`ALTER TYPE "AuthMailKind" ADD VALUE 'LEGAL_REVISION_NOTICE';`);
    expect(sql.match(/'LEGAL_REVISION_NOTICE'/gu)).toHaveLength(1);
  });

  it('판마다 한 행인 개정 안내 기록은 판을 가리키고 음수가 아닌 회원 수만 담는다', () => {
    const sql = readLegalRevisionNoticeMigration();

    expect(sql).toContain(
      'CREATE TABLE "LegalRevisionNotice" ( "legalVersionId" TEXT NOT NULL, "recipientCount" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "LegalRevisionNotice_pkey" PRIMARY KEY ("legalVersionId") );',
    );
    expect(sql).toContain(
      'ALTER TABLE "LegalRevisionNotice" ADD CONSTRAINT "LegalRevisionNotice_legalVersionId_fkey" FOREIGN KEY ("legalVersionId") REFERENCES "LegalDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;',
    );
    expect(sql).toContain(
      'ADD CONSTRAINT "LegalRevisionNotice_recipientCount_check" CHECK ("recipientCount" >= 0);',
    );
  });

  it('백오피스 회원 수 view를 지워 migration 뒤 남는 view가 없다', () => {
    const sql = readLegalRevisionNoticeMigration();

    expect(sql).toContain('DROP VIEW "LegalNoticeRecipientCount";');
    expect([...readMigrationViews().keys()]).toEqual([]);
  });
});
