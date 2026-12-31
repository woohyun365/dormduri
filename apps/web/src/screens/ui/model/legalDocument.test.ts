import { describe, expect, it } from 'vitest';
import type { LegalDocumentSection } from '@repo/legal-contract';
import { seedActiveLegalDocument } from '@/legal/test-support/legal-seed-documents';
import {
  groupsTable,
  pairsTable,
  plainTable,
  recordsTable,
} from '../legal/__stories__/tableSamples';
import {
  isLegalLink,
  splitLegalName,
  toLegalBlocks,
  toLegalLines,
  toLegalTableView,
  toLegalToc,
  type LegalTableView,
} from './legalDocument';

type Table = Extract<LegalDocumentSection, { type: 'table' }>;
const table = (headers: string[], rows: string[][]): Table => ({ type: 'table', headers, rows });

// Puts a view back into the published table: what it reads as must be the same names and cells in the same places.
function published(source: Table, view: LegalTableView): Pick<Table, 'headers' | 'rows'> {
  const { headers } = source;
  const row = (name: string, fields: { header: string; value: string }[]) =>
    headers.map((header, at) =>
      at === 0 ? name : (fields.find((field) => field.header === header)?.value ?? '(missing)'),
    );
  switch (view.kind) {
    case 'table':
      return source;
    case 'pairs':
      return { headers: view.headers, rows: view.rows.map(({ name, value }) => [name, value]) };
    case 'records':
      return {
        headers: [view.nameHeader, ...(view.records[0]?.fields ?? []).map(({ header }) => header)],
        rows: view.records.map(({ name, fields }) => row(name, fields)),
      };
    case 'groups': {
      const names = new Set([
        view.nameHeader,
        ...view.columns,
        ...view.groups.flatMap(({ shared }) => shared.map(({ header }) => header)),
      ]);
      return {
        headers: headers.filter((header) => names.has(header)),
        rows: view.groups.flatMap(({ name, shared, rows }) =>
          rows.map((cells) =>
            row(name, [
              ...shared,
              ...cells.map((value, at) => ({ header: view.columns[at] ?? '', value })),
            ]),
          ),
        ),
      };
    }
  }
}

const documents = [
  'TERMS_OF_SERVICE',
  'PRIVACY_POLICY',
  'PERSONAL_DATA_COLLECTION_USE_CONSENT',
  'AGE_14_OR_ABOVE_NOTICE',
] as const;
const seedTables = documents.flatMap((kind) =>
  seedActiveLegalDocument(kind).sections.filter(
    (section): section is Table => section.type === 'table',
  ),
);

describe('the way a published table reads', () => {
  it('keeps every column name and cell in its place, in the documents in effect and in each shape (G-LU1)', () => {
    expect(seedTables.length).toBeGreaterThan(4);
    for (const source of [...seedTables, pairsTable, groupsTable, recordsTable]) {
      const view = toLegalTableView(source);
      expect(view.kind, source.caption).not.toBe('table');
      expect(published(source, view)).toEqual({ headers: source.headers, rows: source.rows });
    }
  });

  it('puts the sub-processors under their processor and its address once', () => {
    expect(toLegalTableView(groupsTable)).toMatchObject({
      kind: 'groups',
      nameHeader: '수탁자',
      columns: ['재수탁자', '맡는 일', '위치'],
      groups: [
        {
          name: '가나 클라우드',
          shared: [{ header: '공개 주소', value: 'https://example.com/a' }],
        },
        {
          name: '다라 네트워크',
          shared: [{ header: '공개 주소', value: 'https://example.com/b' }],
        },
      ],
    });
  });

  it('gives each row its own name when the names differ or the values are long', () => {
    const headers = ['받는 자', '항목', '기간'];
    const apart = table(headers, [
      ['가', '이메일', '1년'],
      ['나', '이메일', '1년'],
    ]);
    // Two recipients not chosen yet are not one recipient.
    const undecided = table(headers, [
      ['가', '이메일', '1년'],
      ['정해지면 안내', '이메일', '1년'],
      ['정해지면 안내', '접속 기록', '1년'],
    ]);
    const long = table(headers, [
      ['가', '긴 글 '.repeat(60), '1년'],
      ['가', '이메일', '2년'],
    ]);
    for (const source of [apart, undecided, long]) {
      const view = toLegalTableView(source);
      expect(view.kind).toBe('records');
      expect(published(source, view)).toEqual({ headers, rows: source.rows });
    }
  });

  it('never merges the same name when another stands between, so the order stays', () => {
    const source = table(
      ['회사', '일', '곳'],
      [
        ['가', '저장', '한국'],
        ['가', '전송', '한국'],
        ['나', '저장', '미국'],
        ['나', '전송', '미국'],
        ['가', '분석', '독일'],
        ['가', '보관', '독일'],
      ],
    );
    const view = toLegalTableView(source);
    if (view.kind !== 'groups') throw new Error(`read as ${view.kind}`);
    expect(view.groups.map(({ name }) => name)).toEqual(['가', '나', '가']);
    expect(published(source, view)).toEqual({ headers: source.headers, rows: source.rows });
  });

  it.each([
    ['one column', table(['항목'], [['이메일']])],
    ['a row with a missing cell', plainTable],
    ['a row with one cell too many', table(['구분', '항목'], [['필수', '이메일', '1년']])],
    ['two columns of one name', table(['구분', '항목', '항목'], [['필수', '이메일', '학번']])],
    ['a row without a name', table(['구분', '항목'], [['', '이메일']])],
    ['no rows', table(['구분', '항목'], [])],
  ])('leaves %s a table as published', (_what, source) => {
    expect(toLegalTableView(source)).toEqual({ kind: 'table' });
  });
});

describe('the parts of a cell', () => {
  it('breaks only a very long value, at the end of a sentence, and loses no character', () => {
    const cells = [...seedTables, recordsTable].flatMap(({ rows }) => rows.flat());
    for (const cell of cells) expect(toLegalLines(cell).join('')).toBe(cell);
    const longest = cells.reduce((a, b) => (b.length > a.length ? b : a));
    expect(toLegalLines(longest).length).toBeGreaterThan(3);
    expect(toLegalLines('짧은 글. 다음 글.')).toEqual(['짧은 글. 다음 글.']);
  });

  it('sets a long contact in brackets apart from the name, and only that', () => {
    const contact = 'Example, Inc.(1 Example St., Example City. 개인정보 담당 privacy)';
    const { name, detail } = splitLegalName(contact);
    expect(name).toBe('Example, Inc.');
    expect(`${name}${detail}`).toBe(contact);
    expect(splitLegalName('Example (Canada) Ltd.').detail).toBeNull();
  });

  it('opens a cell that is one https address', () => {
    expect(isLegalLink('https://example.com/list')).toBe(true);
    for (const text of [
      'http://example.com',
      'https://example.com 참고',
      'javascript:alert(1)',
      '한국',
    ])
      expect(isLegalLink(text), text).toBe(false);
  });
});

describe('the contents', () => {
  it('list the headings of the top level only, each with the id its heading has', () => {
    const blocks = toLegalBlocks([
      { type: 'heading', level: 2, text: '제1조(목적)' },
      { type: 'heading', level: 3, text: '작은 제목' },
      { type: 'paragraph', text: '글' },
      { type: 'heading', level: 2, text: '제1조(목적)' },
    ]);
    const toc = toLegalToc(blocks);
    expect(toc.map(({ text }) => text)).toEqual(['제1조(목적)', '제1조(목적)']);
    expect(new Set(toc.map(({ id }) => id)).size).toBe(2);
    for (const { id, text } of toc)
      expect(blocks).toContainEqual(expect.objectContaining({ id, text }));
    expect(toLegalToc(toLegalBlocks([{ type: 'paragraph', text: '글' }]))).toEqual([]);
  });
});
