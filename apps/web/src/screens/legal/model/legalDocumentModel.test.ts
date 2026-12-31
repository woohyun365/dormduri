import {
  LegalDocumentKind,
  type LegalDocumentResponse,
  type LegalDocumentSection,
  type LegalVersionComparison,
} from '@repo/legal-contract';
import { describe, expect, it } from 'vitest';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import {
  INTERNAL_COPY_PATTERN,
  RAW_ID_PATTERN,
  copyStrings,
} from '@/screens/ui/test-support/userCopyChecks';
import {
  privacyComparison,
  privacyPage,
  privacyPreviousPage,
  privacyScheduledPage,
  privacyWithScheduledPage,
  sectionKindPage,
  termsPage,
  termsScheduledComparison,
} from '../__stories__/storyDocuments';
import {
  formatLegalCheckedAt,
  MAJOR_CHANGE_LABEL,
  toLegalChangeSummaryView,
  toLegalComparisonView,
  toLegalDocumentView,
  toLegalPageNotices,
  toLegalVersionRows,
} from './legalDocumentModel';
import {
  legalDocumentIntros,
  legalDocumentNames,
  legalScreenCopy,
  legalShellCopy,
} from './legalScreenCopy';

const PRIVACY = LegalDocumentKind.PRIVACY_POLICY;
const TERMS = LegalDocumentKind.TERMS_OF_SERVICE;

// The seed's privacy policy in force and its earlier version, the terms, and the section kind sample.
const documents: Array<[string, LegalDocumentResponse]> = [
  ['privacy policy in force', privacyPage.viewing],
  ['earlier privacy policy', privacyPreviousPage.viewing],
  ['terms of service', termsPage.viewing],
  ['section kind sample', sectionKindPage(TERMS).viewing],
];

function withoutIds(
  blocks: ReturnType<typeof toLegalDocumentView>['blocks'],
): LegalDocumentSection[] {
  return blocks.map((block) => {
    if (block.type !== 'heading') return block;
    return { type: block.type, level: block.level, text: block.text };
  });
}

describe('toLegalDocumentView', () => {
  it.each(documents)(
    'keeps every section of the %s in order and as written (G-LU1)',
    (_label, document) => {
      expect(withoutIds(toLegalDocumentView(document).blocks)).toEqual(document.sections);
    },
  );

  it.each(documents)(
    'lists every article of the %s once, in order, with a unique id (G-LU3)',
    (_label, document) => {
      const view = toLegalDocumentView(document);
      const articles = document.sections.filter(
        (section) => section.type === 'heading' && section.level === 2,
      );
      expect(articles.length).toBeGreaterThan(0);
      expect(view.toc.map(({ text }) => text)).toEqual(
        articles.map((heading) => 'text' in heading && heading.text),
      );
      expect(new Set(view.toc.map((item) => item.id)).size).toBe(view.toc.length);
    },
  );

  it('shows user dates, not raw ids (G-LU5, G-LU10)', () => {
    const { viewing } = privacyPage;
    const view = toLegalDocumentView(viewing);
    expect(view.effectiveDate).toBe(formatLegalDate(viewing.effectiveAt));
    expect(view.lastModifiedDate).toBe('2026년 11월 20일');
    const shown = JSON.stringify([view.effectiveDate, view.lastModifiedDate]);
    for (const raw of [viewing.id, viewing.version, viewing.versionKey]) {
      expect(shown).not.toContain(raw);
    }
  });
});

// The change summary is free text the backoffice writes. Before the major-change marker is a short
// summary line; after it, each sentence is one major change. The screen keeps every character
// (Owner 2026-11-26).
describe('the change summary', () => {
  it('keeps the words before the marker as the summary line and lists each sentence after it', () => {
    expect(
      toLegalChangeSummaryView(
        '2026년 12월 14일부터 적용합니다. 주요 변경: 보관 기간을 늘렸습니다. 기준을 더했습니다.',
      ),
    ).toEqual({
      summary: '2026년 12월 14일부터 적용합니다.',
      majorChanges: ['보관 기간을 늘렸습니다.', '기준을 더했습니다.'],
    });
  });

  it('lists the major changes alone when the summary starts with the marker', () => {
    expect(toLegalChangeSummaryView('주요 변경: 표를 고쳤습니다. 기준을 적었습니다.')).toEqual({
      summary: undefined,
      majorChanges: ['표를 고쳤습니다.', '기준을 적었습니다.'],
    });
  });

  it('keeps a summary without the marker, or with nothing after it, as the summary line', () => {
    const terms = termsPage.viewing.changeSummary ?? '';
    for (const text of [terms, '조문 구조를 정리했습니다. 주요 변경:']) {
      expect(toLegalChangeSummaryView(text)).toEqual({ summary: text, majorChanges: [] });
    }
  });

  it('keeps every character of the seed summaries in order (G-LU1)', () => {
    for (const [, document] of documents) {
      const text = document.changeSummary;
      if (!text) continue;
      const view = toLegalDocumentView(document).changeSummary;
      const shown = [
        view?.summary,
        view?.majorChanges.length ? `${MAJOR_CHANGE_LABEL}:` : undefined,
        ...(view?.majorChanges ?? []),
      ].filter(Boolean);
      expect(shown.join(' ')).toBe(text.replace(/\s+/g, ' ').trim());
    }
  });
});

describe('the section kind sample', () => {
  it('holds every section kind and variant the contract allows', () => {
    const kinds = sectionKindPage(TERMS).viewing.sections.map((section) => {
      if (section.type === 'heading') return `heading-${section.level}`;
      if (section.type === 'list') return section.ordered ? 'list-ordered' : 'list-unordered';
      if (section.type === 'callout') return `callout-${section.tone}`;
      return section.type;
    });
    expect(new Set(kinds)).toEqual(
      new Set([
        'heading-2',
        'heading-3',
        'heading-4',
        'paragraph',
        'list-ordered',
        'list-unordered',
        'table',
        'callout-INFO',
        'callout-WARNING',
      ]),
    );
  });
});

describe('versions', () => {
  it('maps the page response to numbered rows with user periods and both addresses of a version (G-LU5)', () => {
    const scheduledKey = privacyScheduledPage.viewing.versionKey;
    const rows = toLegalVersionRows(PRIVACY, privacyWithScheduledPage);
    expect(rows.map(({ changes: _changes, ...row }) => row)).toEqual([
      {
        versionKey: scheduledKey,
        number: 3,
        status: 'scheduled',
        period: { from: scheduledKey, until: null },
        href: `/privacy?version=${scheduledKey}`,
        versionHref: `/privacy?version=${scheduledKey}`,
      },
      {
        versionKey: '2026-11-20',
        number: 2,
        status: 'current',
        period: { from: '2026-11-20', until: privacyWithScheduledPage.viewing.appliesUntil },
        href: '/privacy',
        versionHref: '/privacy?version=2026-11-20',
      },
      {
        versionKey: '2026-06-22',
        number: 1,
        status: 'previous',
        period: { from: '2026-06-22', until: '2026-11-19' },
        href: '/privacy?version=2026-06-22',
        versionHref: '/privacy?version=2026-06-22',
      },
    ]);
    expect(
      toLegalVersionRows(PRIVACY, privacyPreviousPage).map(({ versionKey }) => versionKey),
    ).toEqual(['2026-11-20', '2026-06-22']);
  });

  it.each([
    ['주요 변경: 하나입니다.', ['하나입니다.'], 0],
    ['적용일입니다. 주요 변경: 하나입니다. 둘입니다.', ['하나입니다.', '둘입니다.'], 0],
    ['주요 변경: 하나입니다. 둘입니다. 셋입니다. 넷입니다.', ['하나입니다.', '둘입니다.'], 2],
    ['조문 구조를 정리했습니다.', ['조문 구조를 정리했습니다.'], 0],
  ])('lists the first two changes of %j and counts the rest', (changeSummary, shown, more) => {
    const [first] = privacyPage.versions;
    if (!first) throw new Error('the seed has no version');
    const page = { ...privacyPage, versions: [{ ...first, changeSummary }] };
    expect(toLegalVersionRows(PRIVACY, page)[0]?.changes).toEqual({ shown, more });
  });

  it('announces a scheduled version only on the version in force (G-LU5)', () => {
    const scheduledKey = privacyScheduledPage.viewing.versionKey;
    expect(toLegalPageNotices(PRIVACY, privacyPage)).toEqual([]);
    expect(toLegalPageNotices(PRIVACY, privacyWithScheduledPage)).toEqual([
      { kind: 'scheduled', appliesFrom: scheduledKey, href: `/privacy?version=${scheduledKey}` },
    ]);
    // `scheduled` comes with every page; another version's page shows which one it is instead.
    expect(privacyScheduledPage.scheduled).not.toBeNull();
    expect(toLegalPageNotices(PRIVACY, privacyScheduledPage)).toEqual([
      {
        kind: 'other-version',
        status: 'scheduled',
        period: { from: scheduledKey, until: null },
        currentHref: '/privacy',
      },
    ]);
    expect(toLegalPageNotices(PRIVACY, privacyPreviousPage)).toEqual([
      {
        kind: 'other-version',
        status: 'previous',
        period: { from: '2026-06-22', until: '2026-11-19' },
        currentHref: '/privacy',
      },
    ]);
  });
});

describe('the comparison with the version before', () => {
  const section = (text: string): LegalDocumentSection => ({ type: 'paragraph', text });
  const article = (
    heading: string | null,
    change: LegalVersionComparison['articles'][number]['change'],
  ) => ({ heading, change, before: [section(`${heading} 전`)], after: [section(`${heading} 후`)] });

  it('keeps only the changed articles, in order, for the comparison (G-LU5)', () => {
    const view = toLegalComparisonView({
      kind: PRIVACY,
      versionKey: '2026-12-14',
      previousVersionKey: '2026-11-20',
      articles: [
        article(null, 'changed'),
        article('제1조', 'unchanged'),
        article('제2조', 'changed'),
        article('제3조', 'added'),
        article('제4조', 'unchanged'),
        article('제5조', 'removed'),
      ],
    });
    expect(view).toEqual({
      state: 'table',
      articles: [
        article(null, 'changed'),
        article('제2조', 'changed'),
        article('제3조', 'added'),
        article('제5조', 'removed'),
      ],
    });

    const seedView = toLegalComparisonView(privacyComparison);
    const changed = privacyComparison.articles.filter((item) => item.change !== 'unchanged');
    expect(seedView).toEqual({ state: 'table', articles: changed });
    expect(changed.length).toBeGreaterThan(0);
  });

  it('says when no article changed, when there is no version before and when it cannot be read', () => {
    expect(toLegalComparisonView(termsScheduledComparison)).toEqual({ state: 'unchanged' });
    expect(
      toLegalComparisonView({
        kind: TERMS,
        versionKey: '2026-06-22',
        previousVersionKey: null,
        articles: [],
      }),
    ).toEqual({ state: 'first' });
    expect(toLegalComparisonView(null)).toEqual({ state: 'unavailable' });
  });

  it('says there is no version before when the page lists none, even if the comparison cannot be read', () => {
    expect(termsPage.versions.some((row) => row.appliesFrom < termsPage.viewing.appliesFrom)).toBe(
      false,
    );
    expect(toLegalComparisonView(null, termsPage)).toEqual({ state: 'first' });
    expect(toLegalComparisonView(null, privacyPage)).toEqual({ state: 'unavailable' });
  });
});

describe('screen copy', () => {
  it('writes the check time of a kept copy in Korean time', () => {
    expect(formatLegalCheckedAt('2026-11-25T09:30:00.000Z')).toBe('2026년 11월 25일 18:30');
    expect(formatLegalCheckedAt('2026-11-30T15:05:00.000Z')).toBe('2026년 12월 1일 00:05');
  });

  it('names no plan, issue, internal path, raw id or internal state in screen copy (G-LU10)', () => {
    const strings = copyStrings(
      { legalScreenCopy, legalShellCopy, legalDocumentNames, legalDocumentIntros },
      [formatLegalDate('2026-12-14'), formatLegalCheckedAt('2026-11-25T09:30:00.000Z')],
    );
    expect(strings.length).toBeGreaterThan(40);
    for (const text of strings) {
      expect(text).not.toMatch(INTERNAL_COPY_PATTERN);
      expect(text).not.toMatch(RAW_ID_PATTERN);
    }
  });
});
