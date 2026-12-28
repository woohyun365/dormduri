import type {
  LegalArticleChange,
  LegalDocumentPageResponse,
  LegalDocumentResponse,
  LegalDocumentSection,
  LegalVersionComparison,
  LegalVersionStatus,
} from '@repo/legal-contract';
import {
  legalDocumentPaths,
  legalVersionHref,
  type PublicLegalDocumentKind,
} from '../../ui/model/legalAddress';
import { formatLegalDate } from '../../ui/model/legalDates';
import {
  toLegalBlocks,
  toLegalToc,
  type LegalBlock,
  type LegalTocItem,
} from '../../ui/model/legalDocument';

// Input → screen model for a public legal document page. Renderer-neutral: no React, DOM or Next.js.
// The input is the public reading contract (`/page` and `/comparison`); the screen never works out
// which version is in force, the periods or the comparison itself (G-LU5). The document's text and its
// contents come from ui/model/legalDocument.ts, which the window over signup and reconsent reads too.

// The change summary is free text the backoffice writes. The words before the major-change marker are a
// short summary line and each sentence after it is one major change; without the marker, or with nothing
// after it, the whole text is the summary line. Every character stays: sentences split only at their end
// ('…다.' and a space) and the marker's colon becomes the label of the major-change list (Owner
// 2026-11-26).
export type LegalChangeSummaryView = {
  summary: string | undefined;
  majorChanges: string[];
};

const MAJOR_CHANGE_MARKER = '주요 변경:';
export const MAJOR_CHANGE_LABEL = MAJOR_CHANGE_MARKER.slice(0, -1);
const SENTENCE_END = /(?<=다\.)\s+/;

export function toLegalChangeSummaryView(text: string): LegalChangeSummaryView {
  const at = text.indexOf(MAJOR_CHANGE_MARKER);
  const after = at < 0 ? '' : text.slice(at + MAJOR_CHANGE_MARKER.length).trim();
  if (!after) return { summary: text, majorChanges: [] };
  const summary = text.slice(0, at).trim();
  return { summary: summary || undefined, majorChanges: after.split(SENTENCE_END) };
}

export type LegalDocumentView = {
  title: string;
  summaryItems: string[];
  changeSummary: LegalChangeSummaryView | undefined;
  effectiveDate: string;
  lastModifiedDate: string;
  blocks: LegalBlock[];
  toc: LegalTocItem[];
};

export function toLegalDocumentView(document: LegalDocumentResponse): LegalDocumentView {
  const blocks = toLegalBlocks(document.sections);
  return {
    title: document.title,
    summaryItems: document.summaryItems,
    changeSummary: document.changeSummary
      ? toLegalChangeSummaryView(document.changeSummary)
      : undefined,
    effectiveDate: formatLegalDate(document.effectiveAt),
    lastModifiedDate: formatLegalDate(document.lastModifiedAt),
    blocks,
    toc: toLegalToc(blocks),
  };
}

// A version's period of application as the contract gives it (`appliesUntil` null: no end yet).
export type LegalVersionPeriod = { from: string; until: string | null };

export const legalComparisonHeadingId = 'legal-comparison';

// One version of the date picker and the version list, newest first: a version announced and not yet in force, the one in
// force, and earlier ones. The earliest is number 1. `href` is the document as its readers find it; `versionHref` is the
// address of the version itself, which alone tells what it changed (LB-R10), the one in force too.
export type LegalVersionRow = {
  versionKey: string;
  number: number;
  status: LegalVersionStatus;
  period: LegalVersionPeriod;
  href: string;
  versionHref: string;
  changes: LegalVersionChanges;
};

/** What a version changed, for the list: its first major changes and how many more there are, or its summary line. */
export type LegalVersionChanges = { shown: string[]; more: number };

const LISTED_CHANGES = 2;

function toLegalVersionChanges(text: string): LegalVersionChanges {
  const { summary, majorChanges } = toLegalChangeSummaryView(text);
  if (majorChanges.length === 0) return { shown: summary ? [summary] : [], more: 0 };
  const shown = majorChanges.slice(0, LISTED_CHANGES);
  return { shown, more: majorChanges.length - shown.length };
}

export function toLegalVersionRows(
  kind: PublicLegalDocumentKind,
  page: LegalDocumentPageResponse,
): LegalVersionRow[] {
  return page.versions.map((version, index) => ({
    versionKey: version.versionKey,
    number: page.versions.length - index,
    status: version.status,
    period: { from: version.appliesFrom, until: version.appliesUntil },
    href: legalVersionHref(kind, version),
    versionHref: `${legalDocumentPaths[kind]}?version=${version.versionKey}`,
    changes: toLegalVersionChanges(version.changeSummary),
  }));
}

function hasEarlierVersion(
  page: LegalDocumentPageResponse,
  version: { appliesFrom: string },
): boolean {
  return page.versions.some((row) => row.appliesFrom < version.appliesFrom);
}

// The notices above the document: on a version other than the one in force, which version it is and
// a link to the one in force; on the version in force, an announced new version and a link to it.
export type LegalPageNotice =
  | {
      kind: 'other-version';
      status: Exclude<LegalVersionStatus, 'current'>;
      period: LegalVersionPeriod;
      currentHref: string;
    }
  | { kind: 'scheduled'; appliesFrom: string; href: string };

export function toLegalPageNotices(
  kind: PublicLegalDocumentKind,
  page: LegalDocumentPageResponse,
): LegalPageNotice[] {
  const { viewing, scheduled } = page;
  if (viewing.status !== 'current') {
    return [
      {
        kind: 'other-version',
        status: viewing.status,
        period: { from: viewing.appliesFrom, until: viewing.appliesUntil },
        currentHref: legalDocumentPaths[kind],
      },
    ];
  }
  if (scheduled === null) return [];
  return [
    {
      kind: 'scheduled',
      appliesFrom: scheduled.appliesFrom,
      href: legalVersionHref(kind, scheduled),
    },
  ];
}

// The comparison with the version before: the changed, added and removed articles in their order, a
// line when no article changed, nothing for a first version, a line when it cannot be read.
export type LegalComparisonArticle = {
  heading: string | null;
  change: Exclude<LegalArticleChange, 'unchanged'>;
  before: LegalDocumentSection[];
  after: LegalDocumentSection[];
};

export type LegalComparisonView =
  | { state: 'table'; articles: LegalComparisonArticle[] }
  | { state: 'unchanged' }
  | { state: 'first' }
  | { state: 'unavailable' };

// Without a comparison, the page's own list still tells a first version: no version applied before it.
export function toLegalComparisonView(
  comparison: LegalVersionComparison | null,
  page?: LegalDocumentPageResponse,
): LegalComparisonView {
  if (comparison === null) {
    const first = page !== undefined && !hasEarlierVersion(page, page.viewing);
    return { state: first ? 'first' : 'unavailable' };
  }
  if (comparison.previousVersionKey === null) return { state: 'first' };
  const articles = comparison.articles.filter(
    (article): article is LegalComparisonArticle => article.change !== 'unchanged',
  );
  return articles.length === 0 ? { state: 'unchanged' } : { state: 'table', articles };
}

// When this server last confirmed a kept copy, in the reader's words and Korean time:
// '2026-11-25T09:30:00.000Z' → '2026년 11월 25일 18:30'.
export function formatLegalCheckedAt(isoDateTime: string): string {
  const time = Date.parse(isoDateTime);
  if (Number.isNaN(time)) return formatLegalDate(isoDateTime);
  // Korea keeps UTC+9 all year, so the shift is fixed.
  const korea = new Date(time + 9 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${korea.getUTCFullYear()}년 ${korea.getUTCMonth() + 1}월 ${korea.getUTCDate()}일 ${pad(
    korea.getUTCHours(),
  )}:${pad(korea.getUTCMinutes())}`;
}
