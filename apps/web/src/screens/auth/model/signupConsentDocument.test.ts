import { describe, expect, it } from 'vitest';
import type { LegalDocumentSection } from '@repo/legal-contract';
import { seedActiveLegalDocument } from '@/legal/test-support/legal-seed-documents';
import { signupConsentCopy } from './signupCopy';

const { sections } = seedActiveLegalDocument('PERSONAL_DATA_COLLECTION_USE_CONSENT');
const sentences = sections.flatMap((section: LegalDocumentSection) => {
  switch (section.type) {
    case 'list':
      return section.items;
    case 'table':
      return section.rows.map((row) => row.join(' '));
    default:
      return [section.text];
  }
});
const documentText = sentences.join('\n');
const { collectionDetails } = signupConsentCopy;

// The consent step tells what is collected in its own short rows; the member agrees to the document. What the law
// asks to tell (Personal Information Protection Act 15(2)) has to be the same in both, so a new version of the
// document that says otherwise fails here first.
describe('collection consent rows against the active consent document', () => {
  it('lists every required item of the document and no other', () => {
    const table = sections.find((section) => section.type === 'table');
    const required = table?.rows.find((row) => row.some((cell) => cell.includes('필수')));
    const items = required?.find((cell) => cell.includes('이메일'));

    expect(items?.split(', ')).toEqual(collectionDetails.items.detail.split('·'));
  });

  it('says the period and what is kept apart in the words of the document', () => {
    expect(documentText).toContain(collectionDetails.period.detail);
    expect(documentText).toContain(collectionDetails.keptApart.detail);
  });

  it('tells the right to refuse that the document tells', () => {
    expect(documentText).toContain('동의하지 않을 권리가 있');
    expect(collectionDetails.refusal.detail).toContain('동의하지 않을 권리가 있');
  });
});
