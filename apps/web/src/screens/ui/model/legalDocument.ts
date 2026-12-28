import type { LegalDocumentSection } from '@repo/legal-contract';

// A published document's sections → what a reader sees, for every screen that draws one (the public pages, the window
// over signup and reconsent). Pure and renderer-neutral. The sections stay in source order with their text untouched
// (G-LU1); headings only gain an id so the table of contents can link to them (G-LU3).

export type LegalHeadingBlock = Extract<LegalDocumentSection, { type: 'heading' }> & { id: string };
export type LegalBlock = LegalHeadingBlock | Exclude<LegalDocumentSection, { type: 'heading' }>;
export type LegalTocItem = { id: string; text: string };

export function headingId(text: string, index: number): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[\s/·]+/g, '-')
    .replace(/[^\p{Letter}\p{Number}-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug ? `section-${index + 1}-${slug}` : `section-${index + 1}`;
}

export function toLegalBlocks(sections: readonly LegalDocumentSection[]): LegalBlock[] {
  return sections.map((section, index) =>
    section.type === 'heading' ? { ...section, id: headingId(section.text, index) } : section,
  );
}

/** The contents list the articles only: the headings of the document's top level (Owner 2026-12-28). */
export function toLegalToc(blocks: readonly LegalBlock[]): LegalTocItem[] {
  const headings = blocks.filter((block): block is LegalHeadingBlock => block.type === 'heading');
  const top = Math.min(...headings.map(({ level }) => level));
  return headings.filter(({ level }) => level === top).map(({ id, text }) => ({ id, text }));
}

type LegalTable = Extract<LegalDocumentSection, { type: 'table' }>;
export type LegalField = { header: string; value: string };

// How a table reads (Owner 2026-12-28): names and their values instead of columns, so nothing scrolls sideways on a
// phone. Every column name and every cell stays, word for word.
// - pairs: two columns, each row a name and its value.
// - groups: rows that follow each other under one name (a processor and its sub-processors) stand under that name once,
//   with the values every one of them shares; the columns that differ stay a small table. Only where names repeat
//   throughout: a name two rows happen to share (a recipient not chosen yet) does not make the table one of groups.
// - records: each row under its own name, the other columns as names and values.
// - table: a shape none of these reads safely stays the table as published.
export type LegalTableView =
  | { kind: 'pairs'; headers: [string, string]; rows: LegalPair[] }
  | { kind: 'groups'; nameHeader: string; columns: string[]; groups: LegalTableGroup[] }
  | { kind: 'records'; nameHeader: string; records: LegalTableRecord[] }
  | { kind: 'table' };
export type LegalPair = { name: string; value: string };
export type LegalTableGroup = { name: string; shared: LegalField[]; rows: string[][] };
export type LegalTableRecord = { name: string; fields: LegalField[] };

/** A small table under a name holds this many columns, and cells no longer than this. */
const MAX_GROUP_COLUMNS = 3;
const MAX_GROUP_CELL = 120;

export function toLegalTableView({ headers, rows }: LegalTable): LegalTableView {
  const readable =
    headers.length >= 2 &&
    rows.length > 0 &&
    headers.every((header) => header.trim() !== '') &&
    new Set(headers).size === headers.length &&
    rows.every((row) => row.length === headers.length && row[0]?.trim());
  if (!readable) return { kind: 'table' };

  const [nameHeader = '', ...rest] = headers;
  if (rest.length === 1) {
    return {
      kind: 'pairs',
      headers: [nameHeader, rest[0] ?? ''],
      rows: rows.map(([name = '', value = '']) => ({ name, value })),
    };
  }
  return (
    toGroups(headers, rows) ?? {
      kind: 'records',
      nameHeader,
      records: rows.map(([name = '', ...cells]) => ({
        name,
        fields: cells.map((value, at) => ({ header: rest[at] ?? '', value })),
      })),
    }
  );
}

function toGroups(headers: string[], rows: string[][]): LegalTableView | null {
  const runs: string[][][] = [];
  for (const row of rows) {
    const run = runs.at(-1);
    if (run && run[0]?.[0] === row[0]) run.push(row);
    else runs.push([row]);
  }
  if (runs.length * 2 > rows.length) return null;

  const shared: number[] = [];
  const own: number[] = [];
  for (let column = 1; column < headers.length; column += 1) {
    const same = runs.every((run) => run.every((row) => row[column] === run[0]?.[column]));
    (same ? shared : own).push(column);
  }
  const small =
    own.length > 0 &&
    own.length <= MAX_GROUP_COLUMNS &&
    rows.every((row) => own.every((column) => (row[column]?.length ?? 0) <= MAX_GROUP_CELL));
  if (!small) return null;

  return {
    kind: 'groups',
    nameHeader: headers[0] ?? '',
    columns: own.map((column) => headers[column] ?? ''),
    groups: runs.map((run) => ({
      name: run[0]?.[0] ?? '',
      shared: shared.map((column) => ({
        header: headers[column] ?? '',
        value: run[0]?.[column] ?? '',
      })),
      rows: run.map((row) => own.map((column) => row[column] ?? '')),
    })),
  };
}

const LONG_CELL = 400;
const KOREAN_SENTENCE_END = /(?<=[\p{Script=Hangul})]\. )/u;

/** A very long value starts each sentence on its own line. The parts joined are the value, spaces included. */
export function toLegalLines(value: string): string[] {
  return value.length > LONG_CELL ? value.split(KOREAN_SENTENCE_END) : [value];
}

const LONG_NAME = 40;

/** 'Company(address and contact)' → the name and, smaller under it, what the brackets hold. Joined they are the text. */
export function splitLegalName(text: string): { name: string; detail: string | null } {
  const at = text.indexOf('(');
  if (text.length <= LONG_NAME || at <= 0 || !text.endsWith(')'))
    return { name: text, detail: null };
  return { name: text.slice(0, at), detail: text.slice(at) };
}

/** A value that is one web address and nothing else can be opened. */
export function isLegalLink(value: string): boolean {
  return /^https:\/\/\S+$/u.test(value);
}
