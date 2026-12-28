import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { LegalDocumentSection } from '@repo/legal-contract';
import { groupsTable, pairsTable, plainTable, recordsTable } from './__stories__/tableSamples';
import { DocumentBody } from './index';

// What a cell reads as: the dot drawn between two values on a phone is not part of the version.
function words(cell: HTMLElement): string {
  const copy = cell.cloneNode(true) as HTMLElement;
  for (const drawn of copy.querySelectorAll('[aria-hidden]')) drawn.remove();
  return copy.textContent ?? '';
}

type Table = Extract<LegalDocumentSection, { type: 'table' }>;

const show = (...blocks: LegalDocumentSection[]) =>
  render(<DocumentBody blocks={blocks} place="page" />).container;

describe('a published table on screen', () => {
  // Counted, not only found: a cell that stands twice in the version must not hide one that is missing.
  it.each([
    ['names and values', pairsTable],
    ['names with their fields', recordsTable],
    ['a table as published', plainTable],
  ])('says every column name and cell as %s', (_look, table: Table) => {
    let text = show(table).textContent ?? '';
    const all = [table.caption ?? '', ...table.headers, ...table.rows.flat()];
    // Each word is taken out where it was found, the longest first, so that none is found inside another.
    for (const word of all.sort((a, b) => b.length - a.length)) {
      expect(text).toContain(word);
      text = text.replace(word, () => '\n');
    }
  });

  it('says a processor and its address once over its sub-processors, each a row of a table', () => {
    show(groupsTable);
    const names = [...new Set(groupsTable.rows.map(([name = '']) => name))];
    for (const name of names) {
      const own = groupsTable.rows.filter(([processor]) => processor === name);
      const table = screen.getByRole('table', { name });
      expect(within(table).getAllByRole('columnheader').map(words)).toEqual(
        groupsTable.headers.slice(1, 4),
      );
      const [, ...rows] = within(table).getAllByRole('row');
      expect(
        rows.map((row) => [
          words(within(row).getByRole('rowheader')),
          ...within(row).getAllByRole('cell').map(words),
        ]),
      ).toEqual(own.map((row) => row.slice(1, 4)));
      const address = own[0]?.[4] ?? '';
      expect(screen.getAllByRole('link', { name: new RegExp(address, 'u') })).toHaveLength(1);
    }
  });

  it('opens an address in a new tab, so a signup under the window keeps what was typed', () => {
    show(groupsTable);
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });
});
