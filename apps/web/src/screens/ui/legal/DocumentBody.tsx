import type { ReactNode } from 'react';
import type { LegalDocumentSection } from '@repo/legal-contract';
import type { LegalBlock, LegalHeadingBlock } from '../model/legalDocument';
import { legalDocumentCopy } from '../model/legalDocumentCopy';
import { DocumentTable } from './DocumentTable';
import { Notice } from './Notice';

// A published document's text: every section in source order, as written (G-LU1). The public pages, their comparison
// of two versions and the window over signup and reconsent all draw it with this one renderer (Owner 2026-12-28), so a
// version looks and reads the same wherever it is opened. Headings stand apart by size and weight (G-LU4); where the
// text stands moves their levels down under the title or heading above it, and their look follows the source level. A
// heading the contents lead to carries an id.
const sentence = 'break-keep wrap-anywhere';
// Focused after a jump a heading shows no ring: it is a place, not a control. On a page it lands below the header, which
// sticks from lg only (G-LU8).
export const headingJumpClass = 'scroll-mt-4 lg:scroll-mt-24 focus:outline-none';

// Where the text stands: under a page's own title, under a window's title, or under an article's heading in one of the
// two columns that compare versions, where a table keeps the phone's look on a wide screen.
const places = {
  page: { headingShift: 0, headingJump: headingJumpClass, narrow: false },
  window: { headingShift: 1, headingJump: 'scroll-mt-4 focus:outline-none', narrow: false },
  column: { headingShift: 2, headingJump: '', narrow: true },
} as const;
type Place = (typeof places)[keyof typeof places];

type BodyBlock = LegalBlock | LegalDocumentSection;
type HeadingSection = Extract<LegalDocumentSection, { type: 'heading' }>;
type HeadingTag = 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

const headingTags: readonly HeadingTag[] = ['h2', 'h3', 'h4', 'h5', 'h6'];

const headingLook = {
  2: 'mt-12 text-title-3 font-bold text-balance first:mt-0',
  3: 'mt-8 text-body-lg font-bold first:mt-0',
  4: 'mt-6 text-body-lg font-medium first:mt-0',
} as const satisfies Record<HeadingSection['level'], string>;

function Heading({ block, place }: { block: HeadingSection | LegalHeadingBlock; place: Place }) {
  const Tag =
    headingTags[Math.min(block.level - 2 + place.headingShift, headingTags.length - 1)] ?? 'h6';
  const id = 'id' in block ? block.id : undefined;
  return (
    <Tag
      id={id}
      className={`${headingLook[block.level]} ${block.level === 2 && !place.narrow ? 'md:text-title-2' : ''} ${id ? place.headingJump : ''} ${sentence}`}
    >
      {block.text}
    </Tag>
  );
}

function Block({ block, place }: { block: BodyBlock; place: Place }): ReactNode {
  switch (block.type) {
    case 'heading':
      return <Heading block={block} place={place} />;
    case 'paragraph':
      return <p className={`mt-3.5 text-body-lg first:mt-0 ${sentence}`}>{block.text}</p>;
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List
          className={`mt-3.5 space-y-1.5 pl-6 text-body-lg first:mt-0 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex} className={sentence}>
              {item}
            </li>
          ))}
        </List>
      );
    }
    case 'table':
      return <DocumentTable table={block} narrow={place.narrow} />;
    case 'callout':
      return (
        <Notice
          label={legalDocumentCopy.noticeLabel[block.tone]}
          role="note"
          className="mt-4 first:mt-0"
        >
          {block.text}
        </Notice>
      );
  }
}

export function DocumentBody({
  blocks,
  place,
}: {
  blocks: readonly BodyBlock[];
  place: keyof typeof places;
}) {
  return (
    <div>
      {blocks.map((block, index) => (
        <Block
          key={block.type === 'heading' && 'id' in block ? block.id : `${block.type}-${index}`}
          block={block}
          place={places[place]}
        />
      ))}
    </div>
  );
}
