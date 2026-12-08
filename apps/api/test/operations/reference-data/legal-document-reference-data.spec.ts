import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LegalDocumentKind,
  legalDocumentResponseSchema,
  type LegalDocumentKind as LegalDocumentKindValue,
} from '@repo/legal-contract';
import * as legalContract from '@repo/legal-contract';
import * as legalUtil from '@repo/legal-util';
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

// The privacy policy revision that adds the SES delivery result notices (#289, node B Phase B9).
const PRIVACY_SECOND_REVISION_DRAFT_FILE = 'privacy-policy-second-revision.draft.json';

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
      'privacy-policy-first-revision.draft.json',
      'privacy-policy-historical-2026-06-22.json',
      'privacy-policy-second-revision.draft.json',
      'terms-of-service-first-revision.draft.json',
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

  it('처리방침 둘째 개정 초안은 첫 개정에 SES 발송 결과 알림만 더한 중대 고지 초안이다', () => {
    type Table = { type: 'table'; caption: string; headers: string[]; rows: string[][] };
    const first = readFirstRevisionDraft('PRIVACY_POLICY');
    const second = readDraftFile(PRIVACY_SECOND_REVISION_DRAFT_FILE);
    const importSchema = requireSharedSchema('legalDocumentDraftImportSchema');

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
    expect(String(second.changeSummary)).toContain('국외 이전 표');

    const firstSections = first.sections as Array<Record<string, unknown>>;
    const secondSections = second.sections as Array<Record<string, unknown>>;
    const changed = [
      '처리하는 개인정보 항목',
      '주요 보유기간과 파기 기준',
      '개인정보 처리업무의 위탁',
      '개인정보의 국외 이전',
    ];
    expect(secondSections).toHaveLength(firstSections.length);
    secondSections.forEach((section, index) => {
      if (!changed.includes(String(section.caption))) {
        expect(section, `section ${index}`).toEqual(firstSections[index]);
      }
    });
    const tables = (sections: Array<Record<string, unknown>>) =>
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

    // Article 2: the notice items and their 30-day retention (Owner B-PR1-Q2, data-retention DR-R8).
    expect(added('처리하는 개인정보 항목')).toEqual([
      ['이메일 발송 결과 알림', expect.stringContaining('받는 사람 이메일 주소') as unknown],
    ]);
    expect(added('처리하는 개인정보 항목')[0]![1]).toMatch(/머리글.*실패 사유/u);
    expect(added('주요 보유기간과 파기 기준')).toEqual([
      ['이메일 발송 결과 알림', expect.stringContaining('30일 보관 후 삭제') as unknown],
    ]);

    // Article 4: only the Google LLC processing row changes, and one transfer row is added for it.
    expect(added('개인정보 처리업무의 위탁')).toEqual([
      [
        'Google LLC',
        '문의 이메일의 수신·회신·보관, 서비스 이메일 발송 결과 알림의 수신·보관',
        '국외(아래 국외 이전 표)',
        expect.stringContaining('메일 발송 실패 확인') as unknown,
      ],
    ]);
    expect(after['개인정보 처리업무의 위탁']!.rows).toHaveLength(
      before['개인정보 처리업무의 위탁']!.rows.length,
    );
    const transfer = added('개인정보의 국외 이전');
    expect(transfer).toHaveLength(1);
    expect(after['개인정보의 국외 이전']!.rows).toHaveLength(
      before['개인정보의 국외 이전']!.rows.length + 1,
    );
    const [recipient, countryAndMethod, items, purposeAndPeriod, refusal] = transfer[0]!;
    // Personal Information Protection Act Article 28-8(2): the five disclosed items, one per column.
    expect(recipient).toBe(
      before['개인정보의 국외 이전']!.rows.find((row) => row[0]!.startsWith('Google LLC('))![0],
    );
    expect(countryAndMethod).toMatch(/미국.*알림 서비스\(서울 리전\).*운영 메일함/u);
    expect(items).toContain('받는 사람 이메일 주소');
    expect(purposeAndPeriod).toContain('30일');
    expect(refusal).toMatch(/거부.*처리 정지/u);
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
