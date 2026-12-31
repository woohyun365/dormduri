import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  LegalDocumentKind,
  legalDocumentResponseSchema,
  type LegalDocumentKind as LegalDocumentKindValue,
} from '@repo/legal-contract';
import * as legalContract from '@repo/legal-contract';
import * as legalUtil from '@repo/legal-util';
import { WITHDRAWAL_RECORDS_EFFECTIVE_AT } from '#compliance/retention/account-carryovers/withdrawal-records-effective-at.js';
// @ts-expect-error -- seed reference data is plain JS and intentionally imported for regression coverage
import * as legalSeedData from '../../../prisma/seed-data/reference/legal-document-seed-data.js';
// @ts-expect-error -- the legal version seed module is plain JS that reads the JSON data files
import * as legalVersionSeed from '../../../prisma/seed-data/reference/seed-legal-documents.js';

type LegalDocumentSeedRow = {
  id: string;
  kind: LegalDocumentKindValue;
  version: string;
  title: string;
  summaryItems: string[];
  sections: unknown[];
  changeSummary?: string;
};

const seedData = legalSeedData as Record<string, unknown>;
const legalDocumentRows = seedData.LEGAL_DOCUMENT_REFERENCE_ROWS as LegalDocumentSeedRow[];

type LegalVersionSeedRow = {
  id: string;
  kind: LegalDocumentKindValue;
  version: string;
  noticeClass: string;
  consentRequired: boolean;
  effectiveDate: string;
  appliesUntil: string | null;
  title: string;
  summaryItems: string[];
  sections: unknown[];
  changeSummary: string;
};

// Versions and the first revision come from the JSON data files that the seed module reads; the four
// document arrays above hold the bodies of the first published versions.
const versionSeed = legalVersionSeed as Record<string, unknown>;
const legalSeedDirectory = join(process.cwd(), 'prisma/seed-data/reference/legal');

function addDaysToKey(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function requireSeedExport<T>(name: string): T {
  expect(versionSeed[name], `legal version seed export ${name}`).toBeDefined();
  return versionSeed[name] as T;
}

const FIRST_REVISION_DRAFT_FILES = {
  PRIVACY_POLICY: 'privacy-policy-first-revision.draft.json',
  TERMS_OF_SERVICE: 'terms-of-service-first-revision.draft.json',
} as const;

// The privacy policy revision that adds the SES delivery result notices and Sentry, and names the
// re-processors and transfer countries of every processor (#289).
const PRIVACY_SECOND_REVISION_DRAFT_FILE = 'privacy-policy-second-revision.draft.json';
const PRIVACY_THIRD_REVISION_DRAFT_FILE = 'privacy-policy-third-revision.draft.json';
const PRIVACY_FOURTH_REVISION_DRAFT_FILE = 'privacy-policy-fourth-revision.draft.json';
const PRIVACY_FIFTH_REVISION_DRAFT_FILE = 'privacy-policy-fifth-revision.draft.json';
const PRIVACY_SIXTH_REVISION_DRAFT_FILE = 'privacy-policy-sixth-revision.draft.json';
const PRIVACY_SEVENTH_REVISION_DRAFT_FILE = 'privacy-policy-seventh-revision.draft.json';
// The terms of service revision that adds the steps of a restriction and the appeal procedure (Article 8-2, #1489) and
// the advertising article (Article 10-2, #1658).
const TERMS_SECOND_REVISION_DRAFT_FILE = 'terms-of-service-second-revision.draft.json';

function readDraftFile(file: string): Record<string, unknown> {
  // The backoffice import file itself: plain JSON, not a module export.
  return JSON.parse(readFileSync(join(legalSeedDirectory, file), 'utf8')) as Record<
    string,
    unknown
  >;
}

function readFirstRevisionDraft(
  kind: keyof typeof FIRST_REVISION_DRAFT_FILES,
): Record<string, unknown> {
  return readDraftFile(FIRST_REVISION_DRAFT_FILES[kind]);
}

// The Legal schemas are read through the two Legal library surfaces together, so a missing export fails as an assertion.
const legalSurface = { ...legalContract, ...legalUtil } as unknown as Record<
  string,
  { safeParse?: unknown }
>;

function requireSharedSchema(name: string) {
  const schema = legalSurface[name];
  expect(typeof schema?.safeParse, name).toBe('function');
  return schema as unknown as { safeParse: (value: unknown) => { success: boolean } };
}

function findRow(kind: LegalDocumentKindValue): LegalDocumentSeedRow {
  const row = legalDocumentRows.find((candidate) => candidate.kind === kind);
  if (row === undefined) {
    throw new Error(`Missing legal document seed row: ${kind}`);
  }
  return row;
}

function flattenText(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(flattenText);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(flattenText);
  }
  return [];
}

describe('legal document reference seed data', () => {
  it('가입에 필요한 네 종류의 현재 게시 legal document seed를 제공한다', () => {
    expect(legalDocumentRows.map((row) => row.kind).sort()).toEqual(
      [
        LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE,
        LegalDocumentKind.PERSONAL_DATA_COLLECTION_USE_CONSENT,
        LegalDocumentKind.PRIVACY_POLICY,
        LegalDocumentKind.TERMS_OF_SERVICE,
      ].sort(),
    );

    // Effective dates come from the version seed list; the date fields of the four arrays are not read.
    const versionRows = requireSeedExport<LegalVersionSeedRow[]>(
      'LEGAL_DOCUMENT_VERSION_SEED_ROWS',
    );
    for (const row of legalDocumentRows) {
      const version = versionRows.find((candidate) => candidate.id === row.id);
      expect(version, row.id).toBeDefined();
      expect(row.summaryItems.length).toBeGreaterThan(0);
      expect(row.sections.length).toBeGreaterThan(0);
      expect(
        legalDocumentResponseSchema.safeParse({
          id: row.id,
          kind: row.kind,
          version: row.version,
          title: row.title,
          effectiveAt: `${version?.effectiveDate}T00:00:00.000Z`,
          lastModifiedAt: `${version?.effectiveDate}T00:00:00.000Z`,
          summaryItems: row.summaryItems,
          sections: row.sections,
          changeSummary: row.changeSummary,
        }).success,
      ).toBe(true);
    }
  });

  it('판 seed 목록은 처리방침 이전 판 기록과 첫 게시, 나머지 셋의 첫 게시를 시행일과 함께 낸다', () => {
    const versionRows = requireSeedExport<LegalVersionSeedRow[]>(
      'LEGAL_DOCUMENT_VERSION_SEED_ROWS',
    );

    expect(
      versionRows.map((row) => [
        row.id,
        row.kind,
        row.noticeClass,
        row.effectiveDate,
        row.appliesUntil,
      ]),
    ).toEqual([
      ['terms-of-service-2026-06-22', 'TERMS_OF_SERVICE', 'INITIAL', '2026-06-22', null],
      ['privacy-policy-2026-06-22', 'PRIVACY_POLICY', 'INITIAL', '2026-11-20', null],
      [
        'personal-data-collection-use-consent-2026-06-22',
        'PERSONAL_DATA_COLLECTION_USE_CONSENT',
        'INITIAL',
        '2026-06-22',
        null,
      ],
      [
        'age-14-or-above-notice-2026-06-22',
        'AGE_14_OR_ABOVE_NOTICE',
        'INITIAL',
        '2026-06-22',
        null,
      ],
      // The historical record follows the version that took its date, so a re-run never collides.
      [
        'privacy-policy-historical-2026-06-22',
        'PRIVACY_POLICY',
        'HISTORICAL',
        '2026-06-22',
        '2026-11-19',
      ],
    ]);
    expect(new Set(versionRows.map((row) => row.version)).size).toBe(versionRows.length);
    for (const row of versionRows) {
      expect(row.consentRequired, row.id).toBe(false);
      expect(row.changeSummary.trim().length, row.id).toBeGreaterThan(0);
      const reference = legalDocumentRows.find((candidate) => candidate.id === row.id);
      if (reference) {
        // Published versions copy the body of the four document arrays.
        expect([row.title, row.summaryItems, row.sections, row.changeSummary]).toEqual([
          reference.title,
          reference.summaryItems,
          reference.sections,
          reference.changeSummary,
        ]);
      }
    }
  });

  it('판 seed 목록·이전 판 본문·개정 초안은 code가 아닌 JSON data 파일이고 seed module이 모두 읽는다', () => {
    const files = readdirSync(legalSeedDirectory).sort();
    expect(files).toEqual([
      'privacy-policy-fifth-revision.draft.json',
      'privacy-policy-first-revision.draft.json',
      'privacy-policy-fourth-revision.draft.json',
      'privacy-policy-historical-2026-06-22.json',
      'privacy-policy-second-revision.draft.json',
      'privacy-policy-seventh-revision.draft.json',
      'privacy-policy-sixth-revision.draft.json',
      'privacy-policy-third-revision.draft.json',
      'terms-of-service-first-revision.draft.json',
      'terms-of-service-second-revision.draft.json',
      'version-seed-rows.json',
    ]);
    const list = JSON.parse(
      readFileSync(join(legalSeedDirectory, 'version-seed-rows.json'), 'utf8'),
    ) as { versions: Array<{ id: string; content: string }> };
    const contentFiles = list.versions
      .map((entry) => entry.content)
      .filter((content) => content !== 'reference-row');
    // Every body that is not a document array row is a listed data file, and every data file is read.
    expect(
      [
        ...contentFiles,
        ...Object.values(FIRST_REVISION_DRAFT_FILES),
        PRIVACY_SECOND_REVISION_DRAFT_FILE,
        PRIVACY_THIRD_REVISION_DRAFT_FILE,
        PRIVACY_FOURTH_REVISION_DRAFT_FILE,
        PRIVACY_FIFTH_REVISION_DRAFT_FILE,
        PRIVACY_SIXTH_REVISION_DRAFT_FILE,
        PRIVACY_SEVENTH_REVISION_DRAFT_FILE,
        TERMS_SECOND_REVISION_DRAFT_FILE,
        'version-seed-rows.json',
      ].sort(),
    ).toEqual(files);
  });

  it('처리방침 이전 판 기록은 2026-11-20 전에 공개된 본문이다', () => {
    const versionRows = requireSeedExport<LegalVersionSeedRow[]>(
      'LEGAL_DOCUMENT_VERSION_SEED_ROWS',
    );
    const historical = versionRows.find((row) => row.noticeClass === 'HISTORICAL');
    const historicalText = flattenText(historical?.sections ?? []).join('\n');
    const currentText = flattenText(findRow(LegalDocumentKind.PRIVACY_POLICY).sections).join('\n');

    expect(historicalText).toContain('안전성 확보조치 기준에 따라 1년 보관');
    expect(historicalText).not.toContain('운영 관측 저장소');
    expect(currentText).toContain('안전성 확보조치 기준에 따라 2년 보관');
    expect(historical?.changeSummary).toBe(
      '조문형 처리방침 구조에 맞춰 처리 목적, 항목·보유기간, 제3자 제공, 위탁, 권리 행사, 파기·안전조치 기준을 정리하고, 처리업무 수탁자와 국외 이전, 방문 통계, 개인정보 보호책임자와 문의 이메일을 적었습니다.',
    );
  });

  it('처리방침 첫 개정 초안은 가져오기 schema를 통과하는 일반 고지 초안이고 판 행이 아니다', () => {
    const draft = readFirstRevisionDraft('PRIVACY_POLICY');
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');
    const versionRows = requireSeedExport<LegalVersionSeedRow[]>(
      'LEGAL_DOCUMENT_VERSION_SEED_ROWS',
    );

    expect(importSchema.safeParse(draft).success).toBe(true);
    expect(draft).toMatchObject({
      kind: LegalDocumentKind.PRIVACY_POLICY,
      noticeClass: 'GENERAL',
      consentRequired: false,
    });
    expect('id' in draft).toBe(false);
    expect(versionRows.some((row) => row.noticeClass === 'GENERAL')).toBe(false);
    const draftText = flattenText(draft.sections).join('\n');
    // Access record line split: database and session start records 2 years, admin console audit 3 years.
    expect(draftText).toMatch(/2년/u);
    expect(draftText).toMatch(/3년/u);
    expect(draftText).not.toContain('정해지면 안내');
    expect(draftText).toContain('제11조(개인정보 처리방침의 변경)');
  });

  it('처리방침 둘째 개정 초안은 첫 개정에 SES 발송 결과 알림과 Sentry 위탁·국외 이전, 수탁자 넷의 재수탁자와 이전 국가, 로그인·인증·보안 기록과 동의·발송 기록의 보유 기준을 더한 중대 고지 초안이다', () => {
    type Table = { type: 'table'; caption: string; headers: string[]; rows: string[][] };
    type Section = Record<string, unknown>;
    const first = readFirstRevisionDraft('PRIVACY_POLICY');
    const second = readDraftFile(PRIVACY_SECOND_REVISION_DRAFT_FILE);
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');

    // The import schema also caps every table cell at 8,000 characters, which bounds the country lists.
    expect(importSchema.safeParse(second).success).toBe(true);
    // A cross-border transfer added to the privacy policy is a significant change (LB-R10): 30 days of
    // notice, and it can be approved only after the first revision is in effect.
    expect(second).toMatchObject({
      kind: LegalDocumentKind.PRIVACY_POLICY,
      noticeClass: 'SIGNIFICANT',
      consentRequired: false,
    });
    expect('id' in second).toBe(false);
    expect(
      String(second.proposedEffectiveDate) >= addDaysToKey(String(first.proposedEffectiveDate), 30),
    ).toBe(true);
    expect([second.title, second.summaryItems]).toEqual([first.title, first.summaryItems]);

    const SENTRY = 'Functional Software, Inc.(Sentry)';
    const REPROCESSORS = '개인정보 처리업무의 재수탁자';
    const firstSections = first.sections as Section[];
    const secondSections = second.sections as Section[];
    // Two sections are new: the re-processor table after the paragraph below the processing table, and
    // the Sentry paragraph after the Cloudflare Web Analytics paragraph in Article 8.
    const reprocessorIndex = secondSections.findIndex(
      (section) => section.caption === REPROCESSORS,
    );
    const sentryNoticeIndex = secondSections.findIndex(
      (section) => section.type === 'paragraph' && String(section.text).includes(SENTRY),
    );
    expect(secondSections[reprocessorIndex - 2]?.caption).toBe('개인정보 처리업무의 위탁');
    expect(String(secondSections[sentryNoticeIndex - 1]?.text)).toContain(
      'Cloudflare Web Analytics',
    );
    const kept = secondSections.filter(
      (_, index) => index !== reprocessorIndex && index !== sentryNoticeIndex,
    );
    expect(kept).toHaveLength(firstSections.length);
    const purposeIndex = firstSections.findIndex((section) => section.type === 'list');
    const changed = [
      '처리하는 개인정보 항목',
      '주요 보유기간과 파기 기준',
      '개인정보 처리업무의 위탁',
      '개인정보의 국외 이전',
    ];
    const disposalIndex =
      firstSections.findIndex((section) => section.text === '제6조(개인정보의 파기 및 분리 보관)') +
      1;
    kept.forEach((section, index) => {
      if (
        index !== purposeIndex &&
        index !== disposalIndex &&
        !changed.includes(String(section.caption))
      ) {
        expect(section, `section ${index}`).toEqual(firstSections[index]);
      }
    });

    // Article 1: the five purposes stay and the service performance check is added after them.
    const purposesBefore = firstSections[purposeIndex]!.items as string[];
    const purposesAfter = kept[purposeIndex]!.items as string[];
    expect(purposesAfter).toHaveLength(purposesBefore.length + 1);
    expect(purposesAfter.slice(0, -1)).toEqual(purposesBefore);
    expect(purposesAfter.at(-1)).toMatch(/성능 확인\(오류·성능 기록\)/u);

    // Article 6: the withdrawal item grows by the sign-in and security records (data-retention DR-R7,
    // DR-R11 and DR-R12) and by the end of the de-identified account records (DR-R15). The next items say
    // that the disposal record is checked every month (DR-R23) and how long the database backups keep
    // what was deleted (DR-R14).
    const disposalBefore = firstSections[disposalIndex]!.items as string[];
    const disposalAfter = kept[disposalIndex]!.items as string[];
    expect(disposalAfter).toEqual(
      disposalBefore.flatMap((item, index) =>
        index === 2
          ? [
              `${item} 로그인·인증·보안 기록도 탈퇴 후 5일 이내 삭제합니다. 신고·분쟁·제재 기록이 있는 계정의 이메일과 로그인·보안 기록은 분리해 탈퇴 후 3년 보관합니다. 탈퇴한 계정의 비식별 기록은 탈퇴 후 3년이 지나면 삭제하고, 그 계정과 이어진 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제합니다.`,
              '보유기간이 끝난 정보는 자동으로 삭제하고, 삭제한 건수를 파기 기록으로 남겨 개인정보 보호책임자가 매월 확인합니다.',
              '삭제하거나 폐기한 정보는 장애 복구용 데이터베이스 백업에 최대 14일 남아 있다가 자동으로 지워지며, 그동안 서비스 운영에 쓰지 않습니다.',
            ]
          : [item],
      ),
    );

    const tables = (sections: Section[]) =>
      Object.fromEntries(
        sections
          .filter((section) => section.type === 'table')
          .map((section) => [String(section.caption), section as unknown as Table]),
      );
    const before = tables(firstSections);
    const after = tables(secondSections);
    const added = (caption: string) =>
      after[caption]!.rows.filter(
        (row) => !before[caption]!.rows.some((old) => JSON.stringify(old) === JSON.stringify(row)),
      );
    for (const caption of changed) {
      expect(after[caption]!.headers, caption).toEqual(before[caption]!.headers);
    }

    // Article 2: performance measurements and the mail delivery record join the operations record row, and
    // the SES notices and the Sentry error and performance records keep 30 days (data-retention DR-R8 and
    // DR-R9). Sign-in, verification and security records keep the periods auth cleanup applies and leave
    // with the account (DR-R11, DR-R12); consent and mail records stay on the de-identified account row,
    // which goes three years after withdrawal (DR-R15). Verification mail rows keep 90 days (DR-R19),
    // blocks three years after they end (DR-R16), past seasons three years after the season (DR-R17),
    // archived chats three years after archiving (DR-R18), and campaigns and operator alerts one year
    // (a policy row that went with the two tables).
    const operationsRow = (table: Table) => table.rows.find((row) => row[0] === '운영·보안 기록');
    expect(operationsRow(after['처리하는 개인정보 항목']!)).toEqual([
      '운영·보안 기록',
      `${operationsRow(before['처리하는 개인정보 항목']!)![1]}, 화면 표시와 요청 처리의 성능 측정값, 인증·안내 메일 발송 기록(메일 종류, 발송 시각과 결과)`,
    ]);
    expect(added('처리하는 개인정보 항목')).toEqual([
      [
        '계정·인증',
        '이메일, 비밀번호 해시, 이메일 인증 기록, 로그인·로그인 실패·세션 기록(로그인한 기기의 브라우저·운영체제 이름 포함), 약관 동의 기록',
      ],
      ['운영·보안 기록', expect.stringContaining('성능 측정값') as unknown],
      ['이메일 발송 결과 알림', expect.stringContaining('받는 사람 이메일 주소') as unknown],
    ]);
    expect(added('처리하는 개인정보 항목')[2]![1]).toMatch(/머리글.*실패 사유/u);
    expect(added('주요 보유기간과 파기 기준')).toEqual([
      [
        '로그인·인증·보안 기록',
        expect.stringMatching(
          /세션 기록은 .*30일, 로그인 실패 기록은 .*30일, 이메일 인증 기록은 .*7일, 보안 이벤트 기록은 .*90일 .*탈퇴 후 5일 이내 삭제$/u,
        ) as unknown,
      ],
      [
        '신고·분쟁·제재 기록이 있는 탈퇴 계정의 이메일과 로그인·보안 기록',
        expect.stringContaining('탈퇴 후 3년 보관 후 폐기') as unknown,
      ],
      [
        '약관 동의 기록과 안내 메일(비밀번호 변경, 약관·처리방침 개정) 발송 기록',
        expect.stringContaining('비식별화') as unknown,
      ],
      [
        '탈퇴한 계정의 비식별 기록',
        expect.stringContaining('탈퇴 후 3년이 지나면 삭제') as unknown,
      ],
      ['인증 코드 메일 발송 기록', expect.stringMatching(/^메일 발송이 끝난 뒤 90일/u) as unknown],
      [
        '매칭·신고 기록과 제재 등 운영 조치 기록',
        expect.stringContaining('3년 보관 후 파기') as unknown,
      ],
      ['차단 기록', expect.stringContaining('둘 중 한 명이 탈퇴한 때부터 3년') as unknown],
      [
        '채팅 데이터',
        expect.stringMatching(/보관으로 바뀐 뒤 3년이 지나면 .*생긴 뒤 7일에 삭제$/u) as unknown,
      ],
      ['오류·성능 기록', expect.stringContaining('30일 보관 후 삭제') as unknown],
      ['이메일 발송 결과 알림', expect.stringContaining('30일 보관 후 삭제') as unknown],
      ['알림함', expect.stringContaining('만든 뒤 1년 보관 후 삭제') as unknown],
      ['시즌 데이터', expect.stringContaining('시즌 종료 3년 뒤 삭제') as unknown],
      ['지난 시즌 프로필', expect.stringContaining('시즌이 끝난 뒤 3년 보관 후 삭제') as unknown],
    ]);
    expect(after['주요 보유기간과 파기 기준']!.rows.map((row) => row[0])).not.toContain(
      '매칭·차단·신고 기록과 제재 등 운영 조치 기록',
    );

    // Article 4: the Google LLC row gains the SES notices, and Sentry is the one new processor.
    const processing = after['개인정보 처리업무의 위탁']!;
    expect(added('개인정보 처리업무의 위탁')).toEqual([
      [
        'Google LLC',
        '문의 이메일의 수신·회신·보관, 서비스 이메일 발송 결과 알림의 수신·보관',
        '국외(아래 국외 이전 표)',
        expect.stringContaining('메일 발송 실패 확인') as unknown,
      ],
      [
        SENTRY,
        '서비스 오류·성능 기록의 수집·저장·분석',
        '국외(아래 국외 이전 표)',
        expect.stringMatching(/접속 IP.*저장하지 않/u) as unknown,
      ],
    ]);
    expect(processing.rows).toHaveLength(before['개인정보 처리업무의 위탁']!.rows.length + 1);

    // Re-processors of every processor, named one by one (privacy policy guideline section 9).
    const reprocessorTable = after[REPROCESSORS]!;
    expect(reprocessorTable.headers).toEqual([
      '수탁자',
      '재수탁자',
      '맡는 일',
      '위치',
      '공개 주소',
    ]);
    expect([...new Set(reprocessorTable.rows.map((row) => row[0]))]).toEqual(
      processing.rows.map((row) => row[0]),
    );
    const reprocessorsOf = (processor: string) =>
      reprocessorTable.rows.filter((row) => row[0] === processor).map((row) => row[1]);
    expect(reprocessorsOf('Amazon Web Services Korea LLC')).toEqual([
      'Amazon Corporate Services Korea LLC',
    ]);
    expect(reprocessorsOf('Cloudflare, Inc.')).toEqual([
      'Slack Technologies, Inc.',
      'Zendesk, Inc.',
      'Salesforce, Inc.',
      'Cloudflare Ltd.',
      'Cloudflare Pte. Ltd.',
      'Cloudflare Australia Pty Ltd',
      'Cloudflare Germany GmbH',
      'Cloudflare Portugal, Unipessoal Lda.',
      'Cloudflare France SAS',
      'Cloudflare Japan K.K.',
      'Cloudflare (Canada) Information Technology Co., Ltd.',
      'Cloudflare Netherlands B.V.',
      'Cloudflare Middle East FZ-LLC',
      'Cloudflare India Private Limited',
      'Area 1 Security, LLC',
      'Cloudflare Korea LLC',
      'Cloudflare Mexico S. de R.L de C.V.',
      'Cloudflare Malaysia Sdn. Bhd.',
      'Cloudflare Capability Center (India) Private Limited',
      'Cloudflare Sweden AB',
      'Cloudflare Switzerland GmbH',
    ]);
    expect(reprocessorsOf('Google LLC')).toEqual([
      expect.stringContaining('Google 계열사와 Google의 서비스 제공업체') as unknown,
    ]);
    expect(reprocessorsOf(SENTRY)).toEqual([
      'Amazon Web Services, Inc.',
      'Anthropic, PBC',
      'Cloudflare, Inc.',
      'Google LLC (Google Cloud Platform)',
      'Intercom, Inc.',
      'OpenAI, L.L.C.',
      'Sinch Email (Mailgun)',
      'Twilio Inc. (SendGrid)',
      'Functional Software GmbH',
      'Sentry Software Canada Inc.',
      'Sentry Software Netherlands B.V.',
    ]);
    const disclosureOf = (processor: string) => [
      ...new Set(reprocessorTable.rows.filter((row) => row[0] === processor).map((row) => row[4])),
    ];
    expect(disclosureOf('Amazon Web Services Korea LLC')).toEqual([
      'https://aws.amazon.com/compliance/sub-processors/',
    ]);
    expect(disclosureOf('Cloudflare, Inc.')).toEqual([
      'https://www.cloudflare.com/gdpr/subprocessors/cloudflare-services/',
    ]);
    expect(disclosureOf('Google LLC')).toEqual(['https://policies.google.com/privacy?hl=ko']);
    expect(disclosureOf(SENTRY)).toEqual(['https://sentry.io/legal/subprocessors/']);

    // Cross-border transfers: existing rows change only in the country column, which names every
    // country (guideline section 10), and the SES notice and Sentry rows are added.
    const transferBefore = before['개인정보의 국외 이전']!.rows;
    const transferAfter = after['개인정보의 국외 이전']!.rows;
    expect(transferAfter).toHaveLength(transferBefore.length + 2);
    for (const row of transferBefore) {
      const updated = transferAfter.find(
        (candidate) => candidate[0] === row[0] && candidate[2] === row[2],
      );
      expect([updated?.[0], updated?.[2], updated?.[3], updated?.[4]]).toEqual([
        row[0],
        row[2],
        row[3],
        row[4],
      ]);
    }
    const GOOGLE_DATA_CENTER_COUNTRIES = [
      '미국',
      '대만',
      '아일랜드',
      '네덜란드',
      '덴마크',
      '핀란드',
      '독일',
      '일본',
      '칠레',
      '싱가포르',
      '노르웨이',
      '벨기에',
      '말레이시아',
      '영국',
    ];
    const googleRows = transferAfter.filter((row) => row[0]!.startsWith('Google LLC('));
    expect(googleRows).toHaveLength(2);
    for (const row of googleRows) {
      for (const country of GOOGLE_DATA_CENTER_COUNTRIES) {
        expect(row[1], country).toContain(country);
      }
    }
    // Cloudflare lists its network by region; the countries of its re-processors are on that list.
    const cloudflareCountries = transferAfter.find((row) =>
      row[0]!.startsWith('Cloudflare, Inc.('),
    )![1]!;
    for (const region of [
      '북미',
      '중남미·카리브',
      '유럽',
      '중동',
      '아프리카',
      '아시아',
      '중국 본토',
      '오세아니아',
    ]) {
      expect(cloudflareCountries, region).toContain(`${region}: `);
    }
    for (const country of [
      '미국',
      '아일랜드',
      '독일',
      '일본',
      '오스트레일리아',
      '영국',
      '싱가포르',
      '포르투갈',
      '프랑스',
      '캐나다',
      '네덜란드',
      '아랍에미리트',
      '인도',
      '멕시코',
      '말레이시아',
      '스웨덴',
      '스위스',
    ]) {
      expect(cloudflareCountries, country).toContain(country);
    }

    const notices = transferAfter.find((row) => row[2]!.includes('이메일 발송 결과 알림'))!;
    // Personal Information Protection Act Article 28-8(2): the five disclosed items, one per column.
    expect(notices[0]).toBe(transferBefore.find((row) => row[0]!.startsWith('Google LLC('))![0]);
    expect(notices[1]).toMatch(/미국.*알림 서비스\(서울 리전\).*운영 메일함/u);
    expect(notices[2]).toContain('받는 사람 이메일 주소');
    expect(notices[3]).toContain('30일');
    expect(notices[4]).toMatch(/거부.*처리 정지/u);

    const sentryTransfer = transferAfter.find((row) =>
      row[0]!.startsWith('Functional Software, Inc.('),
    )!;
    const [recipient, countryAndMethod, items, purposeAndPeriod, refusal] = sentryTransfer;
    expect(recipient).toContain('45 Fremont Street, 8th Floor, San Francisco, CA 94105');
    expect(recipient).toContain('compliance@sentry.io');
    // Sentry stores events in Frankfurt; its affiliates and US re-processors are the other countries.
    for (const country of ['독일', '미국', '오스트리아', '캐나다', '네덜란드']) {
      expect(countryAndMethod, country).toContain(country);
    }
    expect(countryAndMethod).toMatch(/브라우저 또는 서비스 서버가 정보통신망으로 전송/u);
    expect(items).toMatch(/성능 측정값.*접속 IP/u);
    expect(purposeAndPeriod).toContain('30일');
    expect(refusal).toMatch(/콘텐츠 차단 기능.*처리 정지/u);

    // Article 8: the browser SDK is an automatic collection device like the visit statistics script.
    const sentryNotice = String(secondSections[sentryNoticeIndex]!.text);
    expect(sentryNotice).toContain('쿠키나 브라우저 저장소를 쓰지 않으며');
    expect(sentryNotice).toMatch(/콘텐츠 차단 기능.*서비스 이용에 제한이 없습니다/u);

    // The change summary names every change of this revision; a published summary is final (LB-R6).
    const changeSummary = String(second.changeSummary);
    expect(changeSummary).toContain('발송 결과 알림');
    expect(changeSummary).toContain('국외 이전 표');
    expect(changeSummary).toContain('성능 측정값');
    expect(changeSummary).toContain('재수탁자');
    expect(changeSummary).toContain('이전 국가');
    expect(changeSummary).toContain(
      '로그인·인증·보안 기록과 약관 동의·안내 메일 발송 기록의 보유 기준',
    );
    expect(changeSummary).toContain('탈퇴 후 3년 분리 보관');
    expect(changeSummary).toContain('보관으로 바뀐 대화와 원문을 3년 뒤 삭제');
    expect(changeSummary).toContain('파기 기록 확인');
    expect(changeSummary).toContain(
      '백업에 최대 14일 남아 있다가 자동으로 지워지며, 그동안 서비스 운영에 쓰지 않는다',
    );
    for (const processor of processing.rows.map((row) => row[0]!)) {
      expect(changeSummary, processor).toContain(processor);
    }
  });

  it('처리방침 셋째 개정 초안의 변경 요약은 둘째 개정 초안에서 새로 생기거나 바뀐 표 행의 항목을 모두 말한다', () => {
    type Table = { type: 'table'; caption: string; rows: string[][] };
    const tables = (draft: Record<string, unknown>) =>
      new Map(
        (draft.sections as Array<Record<string, unknown>>)
          .filter((section): section is Table => section.type === 'table')
          .map((table) => [table.caption, table.rows]),
      );
    const second = tables(readDraftFile(PRIVACY_SECOND_REVISION_DRAFT_FILE));
    const third = readDraftFile(PRIVACY_THIRD_REVISION_DRAFT_FILE);
    // Several rows can share a first cell, so a row counts as changed when no identical row was there.
    const changed = [...tables(third)].flatMap(([caption, rows]) =>
      rows
        .filter((row) => {
          const before = new Set((second.get(caption) ?? []).map((other) => JSON.stringify(other)));
          return !before.has(JSON.stringify(row));
        })
        // A row named "복구 이메일(선택)" is named "복구 이메일" in the summary.
        .map((row) => row[0]!.replace(/\(.*\)$/u, '')),
    );

    // A published summary is final (LB-R6), so a changed row the summary leaves out cannot be told later.
    expect(changed.length).toBeGreaterThan(0);
    const changeSummary = String(third.changeSummary);
    for (const item of new Set(changed)) {
      expect(changeSummary, item).toContain(item);
    }
    expect(changeSummary).toContain(
      '알림함 보유 기준에서 회원 전체 공지의 발송 작업 기록과 신고 접수 때 운영자에게 보낸 알림 기록의 보관 기간을 뺐습니다',
    );
  });

  it('처리방침 넷째 개정 초안은 셋째 개정 초안에서 정한 줄만 다르고 변경 요약이 그 줄을 모두 말한다', () => {
    const third = readDraftFile(PRIVACY_THIRD_REVISION_DRAFT_FILE);
    const fourth = readDraftFile(PRIVACY_FOURTH_REVISION_DRAFT_FILE);
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');

    expect(importSchema.safeParse(fourth).success).toBe(true);
    // A new item of processing is a material change (LB-R10).
    expect(fourth).toMatchObject({
      kind: LegalDocumentKind.PRIVACY_POLICY,
      noticeClass: 'SIGNIFICANT',
      consentRequired: false,
    });
    const {
      changeSummary: thirdSummary,
      proposedEffectiveDate: thirdDate,
      sections: thirdSections,
      ...thirdRest
    } = third;
    const { changeSummary, proposedEffectiveDate, sections, ...fourthRest } = fourth;
    expect(fourthRest).toEqual(thirdRest);
    expect(changeSummary).not.toBe(thirdSummary);
    expect(String(proposedEffectiveDate) > String(thirdDate)).toBe(true);

    // Every text of the body, table cells included, in document order.
    const beforeTexts = flattenText(thirdSections);
    const afterTexts = flattenText(sections);
    const count = (texts: string[], text: string) => texts.filter((other) => other === text).length;
    const only = (texts: string[], others: string[]) =>
      [...new Set(texts)].filter((text) => count(texts, text) !== count(others, text));
    // Whole texts, so another change inside one of these lines fails too.
    expect(only(beforeTexts, afterTexts)).toEqual([
      '차단, 신고 접수와 검토 결과 알림, 제재(탈퇴로 제재를 피하려는 재가입 제한 포함), 이의 신청, 문의 처리와 안전한 커뮤니티 운영',
      '다른 회원 정보와 분리하고 암호화해 탈퇴 후 3년 보관 후 폐기. 검토 중인 신고나 이용 정지가 있으면 같은 이메일로 다시 가입하는 것을 제한하려고 이메일을 알아볼 수 없게 바꾼 대조용 값을 따로 두고, 제한이 끝나면 삭제(길어도 탈퇴 후 3년)',
      '이메일·닉네임을 지운 계정 기록과 거기 이어진 약관 동의, 계정 변경, 안내 메일 발송, 닉네임·학적 변경 기록은 탈퇴 후 3년이 지나면 삭제. 그 계정과 이어진 대화·문의·신고 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제',
      '생성일로부터 3년 보관 후 파기. 신고·분쟁 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 분리해 제한 보존. 끝나지 않은 이용 제한이나 재가입 제한의 근거가 된 제재 기록은 그 제한이 끝날 때까지 보관',
      '대화는 다음 시즌이 시작될 때 보관으로 바뀌며, 이때 메시지 원문을 암호화해 분리 보관하고 화면에는 보관 표시만 남김. 보관으로 바뀐 뒤 3년이 지나면 대화와 원문을 함께 삭제. 신고·분쟁 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관. 메시지를 실시간으로 전달하려고 만든 전달 기록은 생긴 뒤 7일에 삭제',
      '법령상 보존, 신고·제재·분쟁 대응, 수사기관 협조 등 보존 근거가 있으면 해당 정보를 현재 이용 중인 회원 정보와 분리해 보관합니다.',
      '탈퇴 요청이 수락되면 현재 계정 식별 정보는 즉시 삭제 또는 비식별화하고 복구 이메일은 즉시 삭제하며, 정상 탈퇴 식별 정보는 제한 보존 후 5일 이내 폐기합니다. 로그인·인증·보안 기록도 탈퇴 후 5일 이내 삭제합니다. 신고·분쟁·제재 기록이 있는 계정의 이메일과 로그인·보안 기록은 분리해 탈퇴 후 3년 보관합니다. 탈퇴한 계정의 비식별 기록은 탈퇴 후 3년이 지나면 삭제하고, 그 계정과 이어진 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제합니다.',
    ]);
    expect(only(afterTexts, beforeTexts)).toEqual([
      '차단, 신고 접수와 검토 결과 알림, 제재(탈퇴로 제재를 피하려는 재가입 제한 포함), 이의 신청, 문의 처리와 답변 안내, 안전한 커뮤니티 운영',
      '닉네임 검토 기록',
      '금칙어에 걸린 닉네임을 운영자가 확인한 기록(검토 상태, 걸린 시각과 검토를 마친 시각, 걸린 금칙어). 닉네임은 담지 않음',
      '회원이 탈퇴할 때까지 보관하고, 탈퇴하면 바로 삭제',
      '다른 회원 정보와 분리하고 암호화해 탈퇴 후 3년 보관 후 폐기. 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관. 검토 중인 신고나 이용 정지가 있으면 같은 이메일로 다시 가입하는 것을 제한하려고 이메일을 알아볼 수 없게 바꾼 대조용 값을 따로 두고, 제한이 끝나면 삭제(길어도 탈퇴 후 3년)',
      '이메일·닉네임을 지운 계정 기록과 거기 이어진 약관 동의, 계정 변경, 안내 메일 발송, 닉네임·학적 변경 기록은 탈퇴 후 3년이 지나면 삭제. 그 계정과 이어진 시즌 참여·대화·문의·신고 기록, 제재 등 운영 조치 기록, 분리 보관한 기록이나 재가입 제한용 값의 보관이 더 남았으면 그 기록이 끝날 때 삭제',
      '생성일로부터 3년 보관 후 파기. 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 분리해 제한 보존. 끝나지 않은 이용 제한이나 재가입 제한의 근거가 된 제재 기록은 그 제한이 끝날 때까지 보관',
      '대화는 다음 시즌이 시작될 때 보관으로 바뀌며, 이때 메시지 원문을 암호화해 분리 보관하고 화면에는 보관 표시만 남김. 보관으로 바뀐 뒤 3년이 지나면 대화와 원문을 함께 삭제. 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관. 메시지를 실시간으로 전달하려고 만든 전달 기록은 생긴 뒤 7일에 삭제',
      '법령상 보존, 신고·제재·분쟁 대응, 수사기관 협조 등 보존 근거가 있으면 보유기간이 지났더라도 그 근거가 끝날 때까지 해당 정보를 현재 이용 중인 회원 정보와 분리해 보관합니다.',
      '탈퇴 요청이 수락되면 현재 계정 식별 정보는 즉시 삭제 또는 비식별화하고 복구 이메일은 즉시 삭제하며, 정상 탈퇴 식별 정보는 제한 보존 후 5일 이내 폐기합니다. 로그인·인증·보안 기록도 탈퇴 후 5일 이내 삭제합니다. 신고·분쟁·제재 기록이 있는 계정의 이메일과 로그인·보안 기록은 분리해 탈퇴 후 3년 보관하고, 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관합니다. 탈퇴한 계정의 비식별 기록은 탈퇴 후 3년이 지나면 삭제하고, 그 계정과 이어진 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제합니다.',
    ]);

    // A published summary is final (LB-R6), so it names every changed line.
    for (const item of [
      '닉네임 검토 기록',
      '탈퇴한 계정의 비식별 기록',
      '시즌 참여 기록',
      '제재 등 운영 조치 기록',
      '분리 보관한 기록',
      '재가입 제한용 값',
      '신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않은 탈퇴 계정 기록, 매칭·신고 기록, 대화',
      '답변 안내',
    ]) {
      expect(changeSummary, item).toContain(item);
    }
  });

  it('처리방침 다섯째 개정 초안은 넷째 개정 초안에서 정한 줄만 다르고 변경 요약이 그 줄을 모두 말한다', () => {
    const fourth = readDraftFile(PRIVACY_FOURTH_REVISION_DRAFT_FILE);
    const fifth = readDraftFile(PRIVACY_FIFTH_REVISION_DRAFT_FILE);
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');

    expect(importSchema.safeParse(fifth).success).toBe(true);
    // New items of processing are a material change (LB-R10).
    expect(fifth).toMatchObject({
      kind: LegalDocumentKind.PRIVACY_POLICY,
      noticeClass: 'SIGNIFICANT',
      consentRequired: false,
    });
    const {
      changeSummary: fourthSummary,
      proposedEffectiveDate: fourthDate,
      sections: fourthSections,
      ...fourthRest
    } = fourth;
    const { changeSummary, proposedEffectiveDate, sections, ...fifthRest } = fifth;
    expect(fifthRest).toEqual(fourthRest);
    expect(changeSummary).not.toBe(fourthSummary);
    expect(String(proposedEffectiveDate) > String(fourthDate)).toBe(true);
    // What the revision announces starts on the day it applies, not before (DR-R27, DR-R28).
    expect(WITHDRAWAL_RECORDS_EFFECTIVE_AT).toEqual(
      new Date(`${String(proposedEffectiveDate)}T00:00:00+09:00`),
    );

    // Every text of the body, table cells included, in document order.
    const beforeTexts = flattenText(fourthSections);
    const afterTexts = flattenText(sections);
    const count = (texts: string[], text: string) => texts.filter((other) => other === text).length;
    const only = (texts: string[], others: string[]) =>
      [...new Set(texts)].filter((text) => count(texts, text) !== count(others, text));
    // Whole texts, so another change inside one of these lines fails too.
    expect(only(beforeTexts, afterTexts)).toEqual([
      '차단, 신고 접수와 검토 결과 알림, 제재(탈퇴로 제재를 피하려는 재가입 제한 포함), 이의 신청, 문의 처리와 답변 안내, 안전한 커뮤니티 운영',
      '이메일·닉네임을 지운 계정 기록과 거기 이어진 약관 동의, 계정 변경, 안내 메일 발송, 닉네임·학적 변경 기록은 탈퇴 후 3년이 지나면 삭제. 그 계정과 이어진 시즌 참여·대화·문의·신고 기록, 제재 등 운영 조치 기록, 분리 보관한 기록이나 재가입 제한용 값의 보관이 더 남았으면 그 기록이 끝날 때 삭제',
      '차단이 유지되는 동안 보관하고, 차단을 풀거나 둘 중 한 명이 탈퇴한 때부터 3년 보관 후 삭제',
      '탈퇴 요청이 수락되면 현재 계정 식별 정보는 즉시 삭제 또는 비식별화하고 복구 이메일은 즉시 삭제하며, 정상 탈퇴 식별 정보는 제한 보존 후 5일 이내 폐기합니다. 로그인·인증·보안 기록도 탈퇴 후 5일 이내 삭제합니다. 신고·분쟁·제재 기록이 있는 계정의 이메일과 로그인·보안 기록은 분리해 탈퇴 후 3년 보관하고, 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관합니다. 탈퇴한 계정의 비식별 기록은 탈퇴 후 3년이 지나면 삭제하고, 그 계정과 이어진 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제합니다.',
    ]);
    expect(only(afterTexts, beforeTexts)).toEqual([
      '차단, 신고 접수와 검토 결과 알림, 제재(탈퇴한 뒤 다시 가입해 제재나 차단을 피하는 일을 막는 조치 포함), 이의 신청, 문의 처리와 답변 안내, 안전한 커뮤니티 운영',
      '탈퇴할 때 고른 이유의 건수로 서비스 개선점 확인',
      '다시 가입한 계정에 이을 기록',
      '탈퇴한 계정에 제재나 임시조치 이력, 검토 중인 신고(탈퇴한 뒤 접수된 신고 포함), 다른 회원이 건 차단, 끝나지 않은 시즌의 참여 철회가 있을 때만 남기는 대조용 값(이메일을 알아볼 수 없게 바꾼 값), 탈퇴한 계정과 다시 가입한 계정의 번호',
      '탈퇴 이유(선택)',
      '탈퇴할 때 고른 이유의 기간별 건수. 누가 언제 골랐는지는 남기지 않음',
      '이메일·닉네임을 지운 계정 기록과 거기 이어진 약관 동의, 계정 변경, 안내 메일 발송, 닉네임·학적 변경 기록은 탈퇴 후 3년이 지나면 삭제. 그 계정과 이어진 시즌 참여·대화·문의·신고 기록, 제재 등 운영 조치 기록, 분리 보관한 기록, 재가입 제한용 값이나 다시 가입한 계정에 이을 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제',
      '같은 이메일로 다시 가입한 계정에 제재 이력, 다른 회원이 건 차단, 끝나지 않은 시즌의 참여 철회를 이으려고 따로 보관하고, 이을 기록이 모두 끝나면 삭제(길어도 탈퇴 후 3년)',
      '건수를 모은 기간이 끝난 뒤 3년 보관 후 삭제',
      '차단이 유지되는 동안 보관하고, 차단을 풀거나 둘 중 한 명이 탈퇴한 때부터 3년 보관 후 삭제. 다른 회원이 건 차단은 차단된 회원이 탈퇴한 뒤 같은 이메일로 다시 가입한 계정에도 이어지며, 원래 차단과 함께 끝남',
      '탈퇴 요청이 수락되면 현재 계정 식별 정보는 즉시 삭제 또는 비식별화하고 복구 이메일은 즉시 삭제하며, 정상 탈퇴 식별 정보는 제한 보존 후 5일 이내 폐기합니다. 로그인·인증·보안 기록도 탈퇴 후 5일 이내 삭제합니다. 신고·분쟁·제재 기록이 있는 계정의 이메일과 로그인·보안 기록은 분리해 탈퇴 후 3년 보관하고, 신고·분쟁·제재 대응이나 법령상 보존이 끝나지 않았으면 끝날 때까지 보관합니다. 탈퇴한 계정의 비식별 기록은 탈퇴 후 3년이 지나면 삭제하고, 그 계정과 이어진 기록의 보관이 더 남았으면 그 기록이 끝날 때 삭제합니다. 탈퇴한 계정에 제재나 임시조치 이력, 검토 중인 신고(탈퇴한 뒤 접수된 신고 포함), 다른 회원이 건 차단, 끝나지 않은 시즌의 참여 철회가 있으면 같은 이메일로 다시 가입한 계정에 잇기 위한 대조용 값을 따로 보관하고, 이을 기록이 모두 끝나면 삭제합니다(길어도 탈퇴 후 3년).',
    ]);

    // A published summary is final (LB-R6), so it names every changed line.
    for (const item of [
      '제재 이력',
      '다른 회원이 건 차단',
      '끝나지 않은 시즌의 참여 철회',
      '이메일을 알아볼 수 없게 바꾼 대조용 값과 계정 번호',
      '길어도 탈퇴 후 3년',
      '탈퇴할 때 이유',
      '기간별 건수',
    ]) {
      expect(changeSummary, item).toContain(item);
    }
  });

  it('처리방침 여섯째 개정 초안은 다섯째 개정 초안에 정한 변경만 정한 자리에 더한 글이다', () => {
    const fifth = readDraftFile(PRIVACY_FIFTH_REVISION_DRAFT_FILE);
    const sixth = readDraftFile(PRIVACY_SIXTH_REVISION_DRAFT_FILE);
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');

    expect(importSchema.safeParse(sixth).success).toBe(true);
    // New items and purposes of processing are a material change (LB-R10); the notice alone asks for no consent (LB-R11).
    expect(sixth).toMatchObject({
      kind: LegalDocumentKind.PRIVACY_POLICY,
      noticeClass: 'SIGNIFICANT',
      consentRequired: false,
      proposedEffectiveDate: '2027-01-01',
    });
    const {
      changeSummary: fifthSummary,
      proposedEffectiveDate: fifthDate,
      sections: fifthSections,
      ...fifthRest
    } = fifth;
    const { changeSummary, proposedEffectiveDate, sections, ...sixthRest } = sixth;
    expect(sixthRest).toEqual(fifthRest);
    expect(changeSummary).not.toBe(fifthSummary);
    expect(String(proposedEffectiveDate) > String(fifthDate)).toBe(true);

    // The fifth body with the decided changes put in their places is the sixth body, so a changed value, a moved row and
    // a doubled text all fail here.
    const expected = structuredClone(fifthSections) as Array<{
      type: string;
      text?: string;
      caption?: string;
      headers?: string[];
      items?: string[];
      rows?: string[][];
    }>;
    const afterHeading = (text: string) =>
      expected.findIndex((section) => section.text === text) + 1;
    const table = (caption: string) => expected.findIndex((section) => section.caption === caption);
    const rowAfter = (caption: string, name: string) =>
      (expected[table(caption)]?.rows ?? []).findIndex(([first]) => first === name) + 1;

    // Article 8: the entry channel cookie, right after the cookies in general.
    expected.splice(
      afterHeading('제8조(자동 수집 장치의 설치·운영 및 거부)') + 1,
      0,
      {
        type: 'paragraph',
        text: '서비스는 들어온 경로별로 방문과 가입의 수를 세기 위해, 로그인하지 않고 방문한 브라우저에 쿠키 하나(이름 __Host-entry-channel)를 경로를 정한 날부터 길어도 7일 동안 둡니다. 이 쿠키에는 들어온 경로의 분류, 처음 연 화면의 종류, 홍보 링크 번호, 경로를 정한 날짜, 마지막으로 센 날짜와 그날 센 행동의 표시만 담고, 사람이나 기기를 구별하는 번호는 담지 않습니다.',
      },
      {
        type: 'paragraph',
        text: '들어온 경로는 바로 앞 화면의 주소, 주소에 붙은 홍보 이름표와 광고 표시, 브라우저 이름을 보고 정하며, 이 값들은 쿠키와 서비스 이용 통계에 담지 않습니다. 경로를 알 수 있는 방문이 다시 있으면 그 경로로 바꾸고 기간을 새로 셉니다. 가입을 마치면 이 쿠키를 지우고, 이 수를 세지 않는 동안에는 새로 두지 않습니다.',
      },
      {
        type: 'paragraph',
        text: '이 쿠키를 원하지 않으면 브라우저 설정에서 쿠키 저장을 막을 수 있고, 막으면 방문과 가입 화면 열기, 학교 이메일 인증을 세지 않습니다. 다만 쿠키를 모두 막으면 로그인할 수 없습니다. 이미 저장된 이 쿠키만 지우는 것은 로그인에 영향을 주지 않으며, 지운 뒤 다시 방문하면 새로 저장될 수 있습니다.',
      },
    );
    // Article 6: the entry channel goes with the recovery email.
    const disposal = expected[afterHeading('제6조(개인정보의 파기 및 분리 보관)')]?.items ?? [];
    const withdrawal = disposal.findIndex((item) => item.includes('복구 이메일은 즉시 삭제하며'));
    disposal[withdrawal] = String(disposal[withdrawal]).replace(
      '복구 이메일은 즉시 삭제하며',
      '복구 이메일과 가입 경로는 즉시 삭제하며',
    );
    // Article 2: the item without consent and the further use with its four criteria close the article.
    expected.splice(
      afterHeading('제3조(개인정보의 제3자 제공)') - 1,
      0,
      {
        type: 'paragraph',
        text: '가입 경로는 회원의 동의 없이 처리하는 항목이며, 회원가입 때 받는 개인정보 수집·이용 동의에는 들어 있지 않아 「개인정보 보호법」 제22조 제3항에 따라 따로 알립니다. 근거는 같은 법 제15조 제1항 제6호(개인정보처리자의 정당한 이익)이고, 어느 경로로 들어온 회원이 가입하고 계속 이용하는지 세는 데에만 쓰며 운영자 화면에 회원별로 보이지 않습니다. 원하지 않으면 제5조에 따라 처리 정지를 요청할 수 있고, 요청해도 서비스 이용에 제한이 없습니다.',
      },
      {
        type: 'paragraph',
        text: '서비스는 가입, 로그인과 로그인 유지, 시즌 등록, 탈퇴, 신고, 차단 기록과 캠퍼스를 서비스 이용 통계의 수를 세는 데 동의 없이 추가로 이용합니다(「개인정보 보호법」 제15조 제3항, 같은 법 시행령 제14조의2). 아래 기준으로 판단했으며, 개인정보 보호책임자가 이 기준대로 이용하는지 매월 점검합니다.',
      },
      {
        type: 'list',
        items: [
          '처음 수집한 목적과의 관련성: 서비스를 제공하고 안전하게 운영하려고 모은 기록으로 그 서비스가 얼마나 이용되는지 세므로 관련이 있습니다.',
          '예측 가능성: 서비스 운영자가 이용 현황을 수로 확인하는 것은 일반적인 일이라 회원이 예상할 수 있습니다.',
          '회원의 이익 침해 여부: 결과는 회원을 가리키는 값이 없는 수이고, 회원 개인을 평가하거나 이용을 제한하는 데 쓰지 않으므로 회원의 이익을 부당하게 침해하지 않습니다.',
          '안전성 확보 조치: 이 수를 세는 데 쓰는 로그인과 로그인 유지 기록의 이메일과 접속 IP는 알아볼 수 없게 바꾼 값으로 두고, 기록에 접근할 수 있는 권한을 제한하며, 센 결과는 수만 따로 저장합니다.',
        ],
      },
    );
    const retention = '주요 보유기간과 파기 기준';
    expected[table(retention)]?.rows?.splice(
      rowAfter(retention, '탈퇴 이유(선택)'),
      0,
      [
        '가입 경로',
        '가입한 뒤 1년 보관 후 삭제. 그 전에 회원이 탈퇴하면 바로 삭제하고, 처리 정지를 요청하면 지체 없이 삭제',
      ],
      [
        '서비스 이용 통계',
        '센 하루나 한 주의 첫날부터 3년 보관 후 삭제. 회원을 가리키는 값이 없는 수이므로 회원이 탈퇴해도 남음',
      ],
    );
    const items = '처리하는 개인정보 항목';
    expected[table(items)]?.rows?.splice(
      rowAfter(items, '탈퇴 이유(선택)'),
      0,
      [
        '가입 경로',
        '회원이 가입할 때 정해진 들어온 경로의 분류(검색, SNS, 커뮤니티, 메신저, 포스터·전단, 추천, 광고, 기타, 알 수 없음), 처음 연 화면의 종류, 홍보 링크, 기록한 시각',
      ],
      [
        '서비스 이용 통계',
        '아래 서비스 이용 통계 표의 수. 회원이나 방문한 사람을 가리키는 값은 담지 않음',
      ],
    );
    expected.splice(table(items) + 1, 0, {
      type: 'table',
      caption: '서비스 이용 통계로 세는 수',
      headers: ['세는 것', '세는 기간', '나누는 기준'],
      rows: [
        [
          '방문(로그인하지 않은 브라우저마다 하루 한 번)',
          '하루',
          '들어온 경로, 처음 연 화면, 홍보 링크',
        ],
        [
          '가입 화면 열기, 학교 이메일 인증(브라우저마다 각각 하루 한 번)',
          '하루',
          '들어온 경로, 홍보 링크',
        ],
        ['가입', '하루', '들어온 경로, 홍보 링크, 캠퍼스'],
        ['접속한 회원', '한 주', '캠퍼스'],
        [
          '계속 이용하는 회원(같은 주에 가입했거나 같은 시즌에 등록한 회원 가운데 그 뒤에도 접속한 회원)',
          '한 주',
          '가입한 주 또는 시즌. 가입한 주는 들어온 경로나 캠퍼스 하나로 더 나눔',
        ],
        ['탈퇴, 신고, 차단', '한 주', '나누지 않음'],
      ],
    });
    // Article 1: the purpose comes last.
    expected[1]?.items?.push(
      '방문과 가입, 계속 이용하는 회원, 탈퇴·신고·차단의 수를 세어 서비스 개선점 확인(서비스 이용 통계)',
    );
    expect(sections).toEqual(expected);

    // A published summary is final (LB-R6), so all of it is pinned.
    expect(changeSummary).toBe(
      '주요 변경: 방문과 가입, 계속 이용하는 회원, 탈퇴·신고·차단의 수를 세어 서비스 개선에 쓴다는 내용(서비스 이용 통계)을 더했습니다. 회원이 어떤 경로로 들어와 가입했는지(가입 경로)를 동의 없이 처리하는 항목으로 더하고, 그 근거와 처리 정지를 요청하는 방법을 적었습니다. 가입 경로는 가입한 뒤 1년까지 보관하고 탈퇴하면 바로 삭제하며, 서비스 이용 통계는 회원을 가리키는 값이 없는 수로 3년 보관한다는 내용을 더했습니다. 들어온 경로를 길어도 7일 동안 기억하는 쿠키(__Host-entry-channel)에 담는 값과 거부 방법을 더했습니다. 가입, 로그인과 로그인 유지, 시즌 등록, 탈퇴, 신고, 차단 기록과 캠퍼스를 서비스 이용 통계의 수를 세는 데 추가로 이용한다는 내용과 그 판단 기준을 더했습니다. 들어온 경로 쿠키와 가입 경로 기록, 방문·가입 화면 열기·학교 이메일 인증의 수를 세는 일은 이 기능을 연 뒤부터 시작합니다. 나머지 수는 이 처리방침의 시행일부터 생긴 가입·접속·탈퇴·신고·차단을 셉니다.',
    );
  });

  it('처리방침 일곱째 개정 초안은 여섯째 개정 초안에 탈퇴할 때 직접 쓴 글의 목적·항목·보유기간 세 줄만 더한 글이다', () => {
    const sixth = readDraftFile(PRIVACY_SIXTH_REVISION_DRAFT_FILE);
    const seventh = readDraftFile(PRIVACY_SEVENTH_REVISION_DRAFT_FILE);

    expect(requireSharedSchema('legalDocumentDraftImportSchema').safeParse(seventh).success).toBe(
      true,
    );
    const expected = structuredClone(sixth.sections) as Array<{
      caption?: string;
      items?: string[];
      rows?: string[][];
    }>;
    const addAfter = (list: unknown[] | undefined, at: number | undefined, added: unknown) => {
      if (list === undefined || at === undefined || at < 0) throw new Error('no place to add to');
      list.splice(at + 1, 0, added);
    };
    const purposes = expected[1]?.items;
    addAfter(
      purposes,
      purposes?.indexOf('탈퇴할 때 고른 이유의 건수로 서비스 개선점 확인'),
      '탈퇴할 때 직접 쓴 글로 서비스 개선점 확인',
    );
    for (const [caption, text] of [
      [
        '처리하는 개인정보 항목',
        "탈퇴할 때 '그 밖의 이유'를 고른 회원이 쓴 글(200자까지)과 그 글을 받은 기간. 누가 언제 썼는지는 남기지 않음",
      ],
      ['주요 보유기간과 파기 기준', '글을 모은 기간이 끝난 뒤 1년 보관 후 삭제'],
    ]) {
      const rows = expected.find((section) => section.caption === caption)?.rows;
      addAfter(
        rows,
        rows?.findIndex(([name]) => name === '탈퇴 이유(선택)'),
        ['탈퇴할 때 직접 쓴 글(선택)', text],
      );
    }
    // The whole draft, so nothing else of the sixth moves. A published summary is final (LB-R6).
    expect(seventh).toEqual({
      ...sixth,
      sections: expected,
      noticeClass: 'SIGNIFICANT',
      consentRequired: false,
      proposedEffectiveDate: '2027-01-15',
      changeSummary:
        "주요 변경: 탈퇴할 때 '그 밖의 이유'를 고른 회원이 쓴 글(선택)을 처리하는 항목에 더하고, 서비스 개선점을 확인하는 데 쓴다고 적었습니다. 글은 받은 기간만 함께 남기고 누가 언제 썼는지는 남기지 않으며, 글을 모은 기간이 끝난 뒤 1년까지 보관하고 삭제한다는 내용을 더했습니다. 글은 이 처리방침이 시행되고 이 기능을 연 뒤부터 받습니다.",
    });
  });

  it('약관 첫 개정 초안은 시행 중 약관에서 제11조만 LB-R10·LB-R11 기준으로 바꾼 일반 고지 초안이다', () => {
    const draft = readFirstRevisionDraft('TERMS_OF_SERVICE');
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');
    const current = findRow(LegalDocumentKind.TERMS_OF_SERVICE);

    expect(importSchema.safeParse(draft).success).toBe(true);
    expect(draft).toMatchObject({
      kind: LegalDocumentKind.TERMS_OF_SERVICE,
      noticeClass: 'GENERAL',
      consentRequired: false,
      proposedEffectiveDate: readFirstRevisionDraft('PRIVACY_POLICY').proposedEffectiveDate,
    });
    expect('id' in draft).toBe(false);
    expect([draft.title, draft.summaryItems]).toEqual([current.title, current.summaryItems]);

    const sections = draft.sections as Array<{ type: string; text?: string }>;
    const currentSections = current.sections as Array<{ type: string; text?: string }>;
    const articleRange = (list: Array<{ type: string; text?: string }>) => {
      const start = list.findIndex((section) => section.text === '제11조(약관 변경)');
      const end = list.findIndex((section, index) => index > start && section.type === 'heading');
      return { start, end };
    };
    const draftArticle = articleRange(sections);
    const currentArticle = articleRange(currentSections);
    // Everything outside Article 11 stays as it is.
    expect(sections.slice(0, draftArticle.start)).toEqual(
      currentSections.slice(0, currentArticle.start),
    );
    expect(sections.slice(draftArticle.end)).toEqual(currentSections.slice(currentArticle.end));

    const articleText = sections
      .slice(draftArticle.start, draftArticle.end)
      .map((section) => section.text ?? '')
      .join('\n');
    // LB-R10: 7 days, 30 days and mail for an adverse change, side-by-side articles.
    expect(articleText).toContain('적용일 7일 전부터');
    expect(articleText).toContain('30일 전부터');
    expect(articleText).toContain('이메일');
    expect(articleText).toContain('변경 전후 조항 대조표');
    // LB-R11: an adverse change needs consent again and silence is not consent.
    expect(articleText).toContain('다시 동의를 받고');
    expect(articleText).toContain('동의한 것으로 보지 않습니다');
    expect(articleText).not.toContain('요청할 수 있습니다');
  });

  it('약관 둘째 개정 초안은 첫 개정에서 제8조의 이의 항목을 고치고 제8조의2와 제10조의2를 더한 중대 고지·재동의 초안이다', () => {
    type Section = { type: string; text?: string; items?: string[] };
    const first = readFirstRevisionDraft('TERMS_OF_SERVICE');
    const second = readDraftFile(TERMS_SECOND_REVISION_DRAFT_FILE);

    expect(requireSharedSchema('legalDocumentDraftImportSchema').safeParse(second).success).toBe(
      true,
    );
    // A change against the member's interest is a significant one and asks again (LB-R10, LB-R11).
    expect(second).toMatchObject({
      kind: LegalDocumentKind.TERMS_OF_SERVICE,
      noticeClass: 'SIGNIFICANT',
      consentRequired: true,
    });
    expect('id' in second).toBe(false);
    expect(
      String(second.proposedEffectiveDate) >= addDaysToKey(String(first.proposedEffectiveDate), 30),
    ).toBe(true);
    expect([second.title, second.summaryItems]).toEqual([first.title, first.summaryItems]);

    const firstSections = first.sections as Section[];
    const secondSections = second.sections as Section[];
    const added = secondSections.findIndex(
      ({ text }) => text === '제8조의2(이용 제한과 이의 신청)',
    );
    expect(secondSections[added - 2]?.text).toBe('제8조(신고, 차단 및 운영 조치)');
    const advertising = secondSections.findIndex(({ text }) => text === '제10조의2(광고)');
    expect(secondSections[advertising - 2]?.text).toBe('제10조(서비스 변경, 중단 및 책임 제한)');
    const additions = [added, added + 1, advertising, advertising + 1];
    const kept = secondSections.filter((_, index) => !additions.includes(index));
    expect(kept).toHaveLength(firstSections.length);
    const changed = kept.flatMap((section, index) =>
      isDeepStrictEqual(section, firstSections[index]) ? [] : [index],
    );
    expect(changed).toEqual([added - 1]);
    const [before, after] = [firstSections[added - 1]?.items, kept[added - 1]?.items];
    expect(after).toHaveLength(before?.length ?? 0);
    expect(after?.filter((item, index) => item !== before?.[index])).toEqual([
      '신고 처리 결과에 이의가 있는 회원은 서비스 내 문의 경로에서 이의를 신청할 수 있습니다. 제재와 임시 제한에 대한 이의는 제8조의2를 따릅니다.',
    ]);

    const article = secondSections[added + 1]?.items ?? [];
    expect(article).toHaveLength(7);
    expect(article[6]).toBe(
      '탈퇴한 뒤 같은 이메일로 다시 가입하면 앞 계정의 이용 제한 이력, 다른 회원이 건 차단, 끝나지 않은 시즌의 참여 철회가 새 계정에 이어집니다. 이어진 이용 제한 이력은 다음 이용 제한의 단계를 정할 때 함께 셉니다.',
    );
    expect(secondSections[advertising + 1]?.items).toEqual([
      '운영자는 서비스를 운영하는 데 필요한 비용을 마련하기 위해 서비스 화면에 광고를 실을 수 있습니다. 광고에는 광고임을 알 수 있게 표시합니다.',
      '광고를 보이는 데 쓰는 쿠키와 개인정보의 처리는 개인정보 처리방침에 적습니다. 동의가 필요한 것은 따로 동의를 받으며, 동의하지 않아도 서비스를 이용할 수 있습니다.',
      '회원이 광고를 보고 다른 사업자의 상품이나 서비스를 이용하는 것은 회원과 그 사업자 사이의 거래입니다. 다만 운영자의 고의나 과실로 생긴 손해에 대한 책임은 줄어들지 않습니다.',
      '광고를 이메일이나 알림으로 보내려면 법령에 따라 미리 따로 동의를 받습니다.',
    ]);
    // A published summary is final (LB-R6), so all of it is pinned.
    expect(second.changeSummary).toBe(
      '주요 변경: 제8조의2를 더해 이용 제한의 단계와 알리는 방법, 정지된 회원이 이용할 수 있는 기능, 이의 신청 횟수와 결과 기한, 탈퇴 뒤 재가입 제한과 다시 가입한 계정에 이어지는 기록을 적었습니다. 서비스 화면에 광고를 실을 수 있다는 조항(제10조의2)을 더했습니다.',
    );
    expect(article.join('\n')).toContain('조치마다 한 번 이의를 신청할 수 있습니다');
    expect(article.join('\n')).toContain('7일 안에 다시 검토한 결과를 알리며');
    expect(flattenText(second).join('\n')).not.toMatch(
      /<\/?[a-z]|Phase|plan|issue|#\d+|session|ticket/iu,
    );
  });

  it('seed copy는 raw HTML/script와 plan-dependent 표현을 포함하지 않는다', () => {
    const allText = [
      ...legalDocumentRows,
      ...(versionSeed.LEGAL_DOCUMENT_VERSION_SEED_ROWS as unknown[]),
      readFirstRevisionDraft('PRIVACY_POLICY'),
      readFirstRevisionDraft('TERMS_OF_SERVICE'),
    ]
      .flatMap(flattenText)
      .join('\n');

    expect(allText).not.toMatch(/<\/?[a-z][\s\S]*>/i);
    expect(allText).not.toMatch(/<script|javascript:/i);
    expect(allText).not.toMatch(/Phase|phase|plan|issue|#\d+/i);
    expect(allText).not.toContain('개인정보 처리방침에 동의합니다');
    expect(allText).not.toContain('active 사용자');
    expect(allText).not.toMatch(
      /user-facing|read model|payload|tombstone|cache|active 계정|ticket|공개 API/i,
    );
  });

  it('이용약관과 개인정보 처리방침 seed는 공개 전문용 조문형 heading을 포함한다', () => {
    const termsText = flattenText(findRow(LegalDocumentKind.TERMS_OF_SERVICE).sections).join('\n');
    const privacyText = flattenText(findRow(LegalDocumentKind.PRIVACY_POLICY).sections).join('\n');

    expect(termsText).toContain('제1조(목적)');
    expect(termsText).toContain('제2조(정의)');
    expect(termsText).toContain('제12조(문의 및 분쟁 처리)');
    expect(privacyText).toContain('제1조(개인정보의 처리 목적)');
    expect(privacyText).toContain('제2조(처리하는 개인정보 항목 및 보유기간)');
    expect(privacyText).toContain('제4조(개인정보 처리업무의 위탁 및 국외 이전)');
    expect(privacyText).toContain('제11조(개인정보 처리방침의 변경)');
  });

  it('개인정보 처리방침 seed는 국외 이전 표에 법정 공개 다섯 항목 열을 둔다', () => {
    const privacySections = findRow(LegalDocumentKind.PRIVACY_POLICY).sections as Array<{
      type: string;
      caption?: string;
      headers?: string[];
      rows?: string[][];
    }>;
    const transferTable = privacySections.find(
      (section) => section.type === 'table' && section.caption === '개인정보의 국외 이전',
    );

    expect(transferTable?.headers).toEqual([
      '이전받는 자와 연락처',
      '이전 국가·시기·방법',
      '이전 항목',
      '이용 목적과 보유·이용 기간',
      '거부 방법·절차·효과',
    ]);
    expect(transferTable?.rows?.length).toBeGreaterThan(0);
  });
});
