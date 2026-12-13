import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { PublicLegalDocumentKind } from './legalAddress';

// The revision line's documents (D-LU17): the public reading API names every kind with a version
// announced and not yet in force; the line shows only the documents with a public address, the
// privacy policy before the terms, one line each. The collection-use consent and the age notice have
// no public page, so they have no line. The landing and the arrival screen draw the same line.
export type RevisionLine = {
  kind: PublicLegalDocumentKind;
  versionKey: string;
  appliesFrom: string;
};

const lineOrder = [
  'PRIVACY_POLICY',
  'TERMS_OF_SERVICE',
] as const satisfies readonly PublicLegalDocumentKind[];

export function toRevisionLines(notices: readonly LegalRevisionNotice[]): RevisionLine[] {
  return lineOrder.flatMap((kind) => {
    // Two announced versions of one document: the line names the one that applies first.
    const first = notices
      .filter((notice) => notice.kind === kind)
      .reduce<LegalRevisionNotice | null>(
        (earliest, notice) =>
          earliest === null || notice.appliesFrom < earliest.appliesFrom ? notice : earliest,
        null,
      );
    return first ? [{ kind, versionKey: first.versionKey, appliesFrom: first.appliesFrom }] : [];
  });
}

// The line's words: one line per document with a version announced and not yet in force (D-LU17). The document
// names are the names the footers link; the privacy line names the policy by law (LB-R1).
export const revisionNoticeCopy = {
  regionLabel: '개정 예고',
  names: {
    PRIVACY_POLICY: '개인정보 처리방침',
    TERMS_OF_SERVICE: '이용약관',
  } satisfies Record<PublicLegalDocumentKind, string>,
  line: (date: string, name: string) => `${date}부터 ${name}이 바뀝니다.`,
  linkLabel: (name: string) => `새 ${name} 보기`,
} as const;
