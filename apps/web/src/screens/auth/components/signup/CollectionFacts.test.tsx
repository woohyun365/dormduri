import { render, screen } from '@testing-library/react';
import type { LegalDocumentSection } from '@repo/legal-contract';
import { describe, expect, it } from 'vitest';
import { seedActiveLegalDocument } from '@/legal/test-support/legal-seed-documents';
import { CollectionFacts } from './CollectionFacts';

const everyText = (sections: readonly LegalDocumentSection[]) =>
  sections.flatMap((section) => {
    switch (section.type) {
      case 'list':
        return section.items;
      case 'table':
        return section.rows.flat();
      default:
        return [section.text];
    }
  });

describe('CollectionFacts', () => {
  it('shows every sentence, item and table cell of the active consent document, in its order', () => {
    const { sections } = seedActiveLegalDocument('PERSONAL_DATA_COLLECTION_USE_CONSENT');
    const { container } = render(<CollectionFacts sections={sections} />);
    expect(container).toHaveTextContent(everyText(sections).join(''), {
      normalizeWhitespace: false,
    });
  });

  it('shows a version that adds a kind of section or a column', () => {
    const sections: LegalDocumentSection[] = [
      { type: 'heading', level: 2, text: '보유 기간' },
      {
        type: 'table',
        headers: ['구분', '항목', '기간'],
        rows: [['필수', '이메일', '탈퇴 때까지']],
      },
      { type: 'list', ordered: true, items: ['먼저', '나중'] },
      { type: 'callout', tone: 'INFO', text: '새 안내' },
    ];
    render(<CollectionFacts sections={sections} />);
    for (const text of everyText(sections)) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getAllByRole('list').map((list) => list.tagName)).toEqual(['UL', 'OL']);
  });
});
