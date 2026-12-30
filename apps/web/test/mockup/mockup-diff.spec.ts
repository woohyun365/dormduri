import { describe, expect, it } from 'vitest';
import {
  compareScreens,
  configProblems,
  exitCodeOf,
  explanationOf,
  joinPieces,
  judge,
  pairTexts,
  type Config,
  type LetterItem,
  type MarkItem,
  type ScreenItem,
  type ShapeItem,
} from '../../scripts/mockup/diff.mjs';
import { mayHoldResults, reportPage, reportText } from '../../scripts/mockup/report.mjs';

const noBox = { fill: 'none', radius: 0, height: 0, width: 0, border: 0, borderColor: 'none' };
const button = { ...noBox, fill: '#4353ff', radius: 8, height: 54, width: 200 };
const letters = (text: string, change: Partial<LetterItem> = {}): LetterItem => ({
  kind: 'text',
  text,
  x: 20,
  y: 0,
  width: 100,
  height: 20,
  size: 17,
  weight: 400,
  color: '#10131f',
  behind: '#ffffff',
  box: noBox,
  ...change,
});
const shape = (kind: ShapeItem['kind'], change: Partial<ShapeItem> = {}): ShapeItem => ({
  kind,
  text: '',
  x: 20,
  y: 0,
  width: 24,
  height: 24,
  color: '#10131f',
  strokeWidth: 2,
  ...change,
});
const mark = (box: Partial<MarkItem['box']> = {}, y = 0): MarkItem => {
  const drawn = { ...noBox, border: 1, borderColor: '#868c9f', height: 22, width: 22, ...box };
  return { ...shape('icon'), kind: 'mark', y, color: drawn.fill, box: drawn };
};
const brief = (rows: ReturnType<typeof compareScreens>) =>
  rows.map(({ text, prop, mock, real }) => [text, prop, mock, real]);

describe('pairing', () => {
  it('joins the pieces of one line in one style, whatever their order', () => {
    const joined = joinPieces([
      letters('알림으로 보내요.', { x: 124, y: 1 }),
      letters('답변은'),
      letters('10건', { x: 230, weight: 700 }),
    ]);
    expect(joined.map(({ text }) => text)).toEqual(['답변은 알림으로 보내요.', '10건']);
    expect(joined[0]?.width).toBe(204);
  });

  it('keeps texts apart that stand away from each other', () => {
    expect(joinPieces([letters('이름'), letters('값', { x: 300 })])).toHaveLength(2);
  });

  it('ignores spaces and an ending dot', () => {
    const { pairs, onlyMock, onlyReal } = pairTexts([letters('보내요.')], [letters('보 내요')]);
    expect([pairs.length, onlyMock.length, onlyReal.length]).toEqual([1, 0, 0]);
  });

  it('gives a repeated text to the one closest in size and place, each once', () => {
    const [small, large] = [letters('정지', { size: 15, y: 90 }), letters('정지', { size: 24 })];
    const { pairs, onlyReal } = pairTexts([large, small], [small, large, letters('정지')]);
    expect(pairs.map(({ real }) => real)).toEqual([large, small]);
    expect(onlyReal).toHaveLength(1);
  });
});

describe('differences', () => {
  it('finds none between equal screens, or within the tolerance', () => {
    const screen = [letters('제목'), letters('보내기', { y: 60, box: button }), shape('icon')];
    expect(compareScreens(screen, structuredClone(screen))).toEqual([]);
    const moved = letters('보내기', { x: 32, y: 66, box: { ...button, height: 57, radius: 9 } });
    expect(compareScreens(screen, [letters('제목'), moved, shape('icon')])).toEqual([]);
  });

  it('names every value of a text that differs', () => {
    const real = letters('제목', { size: 15, weight: 700, color: '#474c5e', x: 40 });
    expect(brief(compareScreens([letters('제목')], [real]))).toEqual([
      ['제목', '크기', 17, 15],
      ['제목', '굵기', 400, 700],
      ['제목', '색', '#10131f', '#474c5e'],
      ['제목', '왼쪽', 20, 40],
    ]);
  });

  it('names the box around a text, and takes two round ends for the same', () => {
    const at = (box: Partial<typeof button>) => [letters('보내기', { box: { ...button, ...box } })];
    expect(brief(compareScreens(at({}), at({ height: 48, radius: 12, fill: '#ffffff' })))).toEqual([
      ['보내기', '바탕', '#4353ff', '#ffffff'],
      ['보내기', '모서리', 8, 12],
      ['보내기', '높이', 54, 48],
    ]);
    expect(compareScreens(at({ radius: 999 }), at({ radius: 27 }))).toEqual([]);
    expect(
      brief(
        compareScreens(
          at({ border: 1, borderColor: '#868c9f' }),
          at({ border: 1, borderColor: '#b3261e' }),
        ),
      ),
    ).toEqual([['보내기', '테두리 색', '#868c9f', '#b3261e']]);
  });

  it('names one gap when one text moves, not every text below it', () => {
    const column = (shift: number) => [
      letters('제목'),
      letters('설명', { y: 40 + shift }),
      letters('날짜', { y: 80 + shift }),
    ];
    const rows = compareScreens(column(0), column(20));
    expect(brief(rows)).toEqual([['설명', '간격', 40, 60]]);
    expect(rows[0]?.note).toContain('제목');
  });

  it('names the width of a box, and the place of the first text of a column', () => {
    const at = (width: number, y = 0) => [letters('보내기', { y, box: { ...button, width } })];
    expect(brief(compareScreens(at(480), at(640)))).toEqual([['보내기', '폭', 480, 640]]);
    expect(brief(compareScreens(at(200), at(200, 40)))).toEqual([['보내기', '위쪽', 0, 40]]);
  });

  it('names the color of a band once, not for every text on it', () => {
    const on = (behind: string | null) => [
      letters('제목', { behind }),
      letters('설명', { behind, y: 40 }),
    ];
    expect(brief(compareScreens(on('#ffffff'), on('#f5f6fb')))).toEqual([
      ['제목', '바탕', '#ffffff', '#f5f6fb'],
    ]);
    expect(brief(compareScreens(on('#ffffff'), on(null)))).toEqual([
      ['제목', '바탕', '#ffffff', '그림이나 투명도'],
    ]);
    expect(compareScreens(on(null), on(null))).toEqual([]);
  });

  it('names an icon that moved sideways and a line of another length', () => {
    expect(brief(compareScreens([shape('icon')], [shape('icon', { x: 60 })]))).toEqual([
      ['[그림]', '왼쪽', 20, 60],
    ]);
    const line = shape('line', { height: 1, width: 300 });
    expect(brief(compareScreens([line], [{ ...line, width: 200 }]))).toEqual([
      ['[선]', '폭', 300, 200],
    ]);
    // The one in its place pairs first, in its color or in another one.
    const wide = { ...line, x: 0, width: 390 };
    const missing = ['[선]', '시안에만', '두께 1, 폭 390, 색 #10131f, 왼쪽 0', '없음'];
    expect(brief(compareScreens([wide, line], [line]))).toEqual([missing]);
    expect(brief(compareScreens([wide, line], [{ ...line, color: '#474c5e' }]))).toEqual([
      ['[선]', '색', '#10131f', '#474c5e'],
      missing,
    ]);
  });

  it('names what is on one side only', () => {
    expect(brief(compareScreens([letters('도움말')], [letters('고객센터')]))).toEqual([
      ['도움말', '시안에만', '17/400 #10131f, 왼쪽 20', '없음'],
      ['고객센터', '실제에만', '없음', '17/400 #10131f, 왼쪽 20'],
    ]);
  });

  it('names icons by size, stroke and color, and a different count', () => {
    const real = [shape('icon', { width: 20, strokeWidth: 1.5 })];
    expect(brief(compareScreens([shape('icon')], real))).toEqual([
      ['[그림]', '그림 크기', 24, 20],
      ['[그림]', '그림 선 굵기', 2, 1.5],
    ]);
    expect(brief(compareScreens([shape('icon')], [shape('icon', { color: '#474c5e' })]))).toEqual([
      ['[그림]', '색', '#10131f', '#474c5e'],
    ]);
    const line = shape('line', { height: 1, color: '#e1e4ee' });
    expect(brief(compareScreens([line, { ...line, y: 90 }], [line]))).toEqual([
      ['[선]', '시안에만', '두께 1, 폭 24, 색 #e1e4ee, 왼쪽 20', '없음'],
    ]);
  });
});

// The table of src/screens/mockup-guide.md: every value it names for a kind, with a change that is a difference.
const box = { ...button, border: 1, borderColor: '#868c9f' };
const thinLine = { height: 1, width: 300 };
const documented: [string, ScreenItem, Record<string, Partial<ScreenItem>>][] = [
  [
    'a text',
    letters('제목'),
    {
      크기: { size: 15 },
      굵기: { weight: 700 },
      색: { color: '#474c5e' },
      왼쪽: { x: 40 },
      위쪽: { y: 40 },
      바탕: { behind: '#f5f6fb' },
    },
  ],
  [
    'the box around a text',
    letters('보내기', { box }),
    {
      바탕: { box: { ...box, fill: '#ffffff' } },
      테두리: { box: { ...box, border: 2 } },
      '테두리 색': { box: { ...box, borderColor: '#b3261e' } },
      모서리: { box: { ...box, radius: 12 } },
      폭: { box: { ...box, width: 300 } },
      높이: { box: { ...box, height: 48 } },
    },
  ],
  [
    'an icon',
    shape('icon'),
    {
      '그림 크기': { width: 20 },
      '그림 선 굵기': { strokeWidth: 1.5 },
      색: { color: '#474c5e' },
      왼쪽: { x: 40 },
    },
  ],
  ['a picture', shape('image'), { 폭: { width: 40 }, 높이: { height: 40 }, 왼쪽: { x: 40 } }],
  [
    'a line',
    shape('line', thinLine),
    { 두께: { height: 2 }, 폭: { width: 200 }, 색: { color: '#474c5e' }, 왼쪽: { x: 40 } },
  ],
  [
    'a line that runs down',
    shape('column', thinLine),
    { 두께: { height: 2 }, 색: { color: '#474c5e' }, 왼쪽: { x: 40 } },
  ],
  [
    'a small shape',
    mark({ radius: 4 }),
    {
      바탕: { box: { ...mark({ radius: 4 }).box, fill: '#4353ff' } },
      테두리: { box: { ...mark({ radius: 4 }).box, border: 2 } },
      '테두리 색': { box: { ...mark({ radius: 4 }).box, borderColor: '#b3261e' } },
      모서리: { box: { ...mark({ radius: 4 }).box, radius: 8 } },
      폭: { box: { ...mark({ radius: 4 }).box, width: 26 } },
      높이: { box: { ...mark({ radius: 4 }).box, height: 26 } },
      왼쪽: { x: 40 },
    },
  ],
];

describe.each(documented)('the documented values of %s', (_, item, changes) => {
  const change = (props: string[]): ScreenItem => {
    const changed = props.map((prop) => changes[prop] ?? {});
    const boxes = props.flatMap((prop) => {
      const next = changes[prop];
      return next && 'box' in next && next.box ? [next.box] : [];
    });
    const base = item.box;
    // Two changes of one box: each value from the change that makes it differ.
    const merged = base && {
      ...base,
      ...Object.fromEntries(
        boxes.flatMap((next) =>
          Object.entries(next).filter(([key, value]) => base[key as keyof typeof base] !== value),
        ),
      ),
    };
    return Object.assign({}, item, ...changed, merged && { box: merged }) as ScreenItem;
  };
  const found = (props: string[]) =>
    compareScreens([item], [change(props)])
      .map(({ prop }) => prop)
      .sort();
  const props = Object.keys(changes);

  it('are each named', () => {
    for (const prop of props) expect(found([prop])).toEqual([prop]);
  });

  it('are both named when two differ at once, so that an answer to one does not hide the other', () => {
    for (const first of props)
      for (const second of props.filter((prop) => prop > first))
        expect(found([first, second])).toEqual([first, second].sort());
  });

  // Of a text on one side only the row holds its style and left edge, and not what is around it.
  it.skipIf(item.kind === 'text')('are all in the row of a shape on one side only', () => {
    const only = (shown: ScreenItem) => compareScreens([shown], [])[0]?.mock;
    for (const prop of props) expect(only(change([prop])), prop).not.toBe(only(item));
  });
});

describe('shapes without letters', () => {
  it('names a check box by its size, corner, fill and border', () => {
    const round = mark({ height: 26, width: 26, radius: 13, fill: '#4353ff' }, 30);
    expect(brief(compareScreens([mark({ radius: 4 })], [round]))).toEqual([
      ['[표시]', '바탕', 'none', '#4353ff'],
      ['[표시]', '모서리', 4, 13],
      ['[표시]', '폭', 22, 26],
      ['[표시]', '높이', 22, 26],
    ]);
    expect(compareScreens([mark()], [mark()])).toEqual([]);
  });

  it('counts one px of a small shape, and one that is missing', () => {
    expect(brief(compareScreens([mark()], [mark({ height: 23 })]))).toEqual([
      ['[표시]', '높이', 22, 23],
    ]);
    expect(brief(compareScreens([mark()], []))).toEqual([
      [
        '[표시]',
        '시안에만',
        '바탕 none, 테두리 1, 테두리 색 #868c9f, 모서리 0, 폭 22, 높이 22, 왼쪽 20',
        '없음',
      ],
    ]);
  });

  it('names a small shape that moved sideways', () => {
    expect(brief(compareScreens([mark()], [{ ...mark(), x: 40 }]))).toEqual([
      ['[표시]', '왼쪽', 20, 40],
    ]);
  });

  it('names a line that runs down by its thickness, color and place, not by its length', () => {
    const column = shape('column', { height: 1, width: 300 });
    expect(compareScreens([column], [{ ...column, width: 500 }])).toEqual([]);
    expect(brief(compareScreens([column], [{ ...column, x: 60 }]))).toEqual([
      ['[세로선]', '왼쪽', 20, 60],
    ]);
    expect(brief(compareScreens([column], []))).toEqual([
      ['[세로선]', '시안에만', '두께 1, 색 #10131f, 왼쪽 20', '없음'],
    ]);
  });

  it('names the ground of the page', () => {
    const ground = (color: string) => [shape('ground', { color })];
    expect(brief(compareScreens(ground('#ffffff'), ground('#f5f6fb')))).toEqual([
      ['[바탕]', '색', '#ffffff', '#f5f6fb'],
    ]);
  });
});

// Screens made from a seed: a list whose rows hold a text of their own, a text every row has, a check box and an icon that
// name their row or do not, and a line. What moved or came in must not turn into a difference of something else.
describe.each(Array.from({ length: 60 }, (_, seed) => seed))('a made screen %i', (seed) => {
  const next = (() => {
    let state = seed * 7919 + 17;
    return (limit: number) => {
      state = (state * 48271) % 2147483647;
      return state % limit;
    };
  })();
  const pick = <T>(items: T[]) => items[next(items.length)] as T;
  const step = pick([32, 44, 56, 72]);
  const isNamed = next(2) === 0;
  const names = ['이메일', '전화', '문자', '알림', '공지', '자주 묻는 질문', '내 문의'].slice(
    0,
    3 + next(5),
  );
  type Row = { name: string; items: ScreenItem[] };
  const list: Row[] = names.map((name) => ({
    name,
    items: [
      letters(name, { x: 60 }),
      letters('보기', { x: 260, size: 14 }),
      { ...mark({ fill: pick(['none', '#4353ff']) }), text: isNamed ? name : '' },
      shape('icon', { x: 320, text: isNamed ? name : '', color: pick(['#10131f', '#b3261e']) }),
      shape('line', { width: 300, height: 1, strokeWidth: 0, color: pick(['#dfe2ec', '#474c5e']) }),
    ],
  }));
  const screen = (rows: Row[], top: number): ScreenItem[] =>
    rows.flatMap(({ items }, row) => items.map((item) => ({ ...item, y: top + row * step })));
  const mock = screen(list, 400);
  const top = 400 + next(600) - 300;
  const placeOnly = ['위쪽', '간격'];
  const rowsOf = (real: ScreenItem[]) =>
    brief(compareScreens(mock, real)).filter(([, prop]) => !placeOnly.includes(String(prop)));

  it('has no difference but its place when all of it moved', () => {
    expect(rowsOf(screen(list, top))).toEqual([]);
  });

  it('names what came in, and nothing else', () => {
    const at = next(list.length + 1);
    const added: Row = {
      name: '새 줄',
      items: (list[0] as Row).items.map((item) => ({
        ...item,
        text: item.text === names[0] ? '새 줄' : item.text,
      })),
    };
    const found = rowsOf(screen([...list.slice(0, at), added, ...list.slice(at)], top));
    const label = isNamed ? ' 새 줄' : '';
    expect(found.map(([text, prop]) => `${text} ${prop}`).sort()).toEqual(
      ['새 줄', '보기', `[표시]${label}`, `[그림]${label}`, '[선]']
        .map((text) => `${text} 실제에만`)
        .sort(),
    );
  });

  it('names what is gone, and nothing else', () => {
    const at = next(list.length);
    const found = rowsOf(screen(list.toSpliced(at, 1), top));
    const label = isNamed ? ` ${names[at]}` : '';
    expect(found.map(([text, prop]) => `${text} ${prop}`).sort()).toEqual(
      [String(names[at]), '보기', `[표시]${label}`, `[그림]${label}`, '[선]']
        .map((text) => `${text} 시안에만`)
        .sort(),
    );
  });

  it('names the one value that differs, at its own row', () => {
    const at = next(list.length);
    const changed = (kind: ScreenItem['kind'], change: (item: ScreenItem) => ScreenItem) =>
      rowsOf(
        screen(
          list.map((row, i) =>
            i === at
              ? {
                  ...row,
                  items: row.items.map((item) => (item.kind === kind ? change(item) : item)),
                }
              : row,
          ),
          top,
        ),
      );
    const label = isNamed ? ` ${names[at]}` : '';
    const teal = (item: ScreenItem) => ({ ...item, color: '#0f766e' }) as ScreenItem;
    expect(changed('icon', teal).map((row) => [row[0], row[1], row[3]])).toEqual([
      [`[그림]${label}`, '색', '#0f766e'],
    ]);
    expect(changed('line', teal).map((row) => [row[0], row[1], row[3]])).toEqual([
      ['[선]', '색', '#0f766e'],
    ]);
    const filled = (item: ScreenItem) =>
      ({ ...item, box: { ...item.box, fill: '#0f766e' } }) as ScreenItem;
    expect(changed('mark', filled).map((row) => [row[0], row[1], row[3]])).toEqual([
      [`[표시]${label}`, '바탕', '#0f766e'],
    ]);
  });
});

describe('what stands in a text', () => {
  const icon = (text: string, y: number, change: Partial<ShapeItem> = {}) =>
    shape('icon', { text, y, ...change });

  it('never pairs the shapes of two different texts', () => {
    const mock = [icon('내 문의', 500), icon('탈퇴하기', 556)];
    const real = [icon('내 문의', 470), icon('공지', 526), icon('탈퇴 요청', 582)];
    expect(brief(compareScreens(mock, real)).map(([text, prop]) => [text, prop])).toEqual([
      ['[그림] 탈퇴하기', '시안에만'],
      ['[그림] 공지', '실제에만'],
      ['[그림] 탈퇴 요청', '실제에만'],
    ]);
  });

  it('pairs a shape whose text holds the other one, and one without a text by its place', () => {
    const red = { color: '#b3261e' };
    expect(brief(compareScreens([icon('내 문의', 500)], [icon('내 문의 3건', 510, red)]))).toEqual([
      ['[그림] 내 문의', '색', '#10131f', '#b3261e'],
    ]);
    expect(brief(compareScreens([icon('', 500)], [icon('내 문의', 500, red)]))).toEqual([
      ['[그림]', '색', '#10131f', '#b3261e'],
    ]);
  });

  it('names the fill under a part of a sentence', () => {
    const marked = { ...noBox, fill: '#fff3c4', height: 20, width: 30 };
    const sentence = (box: typeof noBox) => [
      letters('이번 시즌은', { width: 80 }),
      letters('7일', {
        x: 104,
        width: 30,
        box,
        behind: box.fill === 'none' ? '#ffffff' : box.fill,
      }),
      letters('남았어요', { x: 138, width: 60 }),
    ];
    expect(compareScreens(sentence(marked), sentence(marked))).toEqual([]);
    expect(
      brief(compareScreens(sentence(marked), sentence({ ...marked, fill: '#e6ebff' }))),
    ).toEqual([['7일', '바탕', '#fff3c4', '#e6ebff']]);
    expect(brief(compareScreens(sentence(marked), sentence(noBox)))).toContainEqual([
      '7일',
      '시안에만',
      '17/400 #10131f, 왼쪽 104, 바탕 #fff3c4',
      '없음',
    ]);
  });
});

describe('reasons', () => {
  const job = {
    name: 'ask',
    width: 390,
    mock: 'ask.html',
    story: 'support-page-inquirydetail--waiting-user',
  };
  const reason = { why: '읽기 대비', answer: '2026-12-30 "권하는 값으로"' };
  const config: Config = {
    jobs: [job],
    accept: [{ prop: '색', mock: '#8b93a7', real: ['#5f6579'], ...reason }],
    allow: [{ screen: 'ask.*', text: '더 궁금한.*', prop: '높이', mock: 54, real: 48, ...reason }],
  };
  const difference = (
    text: string,
    prop: string,
    mock: string | number,
    real: string | number,
  ) => ({
    text,
    prop,
    mock,
    real,
  });

  it('accepts a decided value in every place of its kind, and only that value', () => {
    for (const prop of ['색', '바탕', '테두리 색'])
      expect(explanationOf(config, 'any', difference('글', prop, '#8b93a7', '#5f6579'))).toBe(
        config.accept?.[0],
      );
    expect(explanationOf(config, 'any', difference('글', '색', '#8b93a7', '#474c5e'))).toBe(
      undefined,
    );
    expect(explanationOf(config, 'any', difference('글', '굵기', '#8b93a7', '#5f6579'))).toBe(
      undefined,
    );
  });

  it('allows one kind of difference of the named text on the named screen', () => {
    const found = (screen: string, text: string, prop: string) =>
      explanationOf(config, screen, difference(text, prop, 54, 48)) !== undefined;
    expect(found('ask-phone', '더 궁금한 점', '높이')).toBe(true);
    expect(found('login', '더 궁금한 점', '높이')).toBe(false);
    expect(found('ask', '아직 더 궁금한 점', '높이')).toBe(false);
    expect(found('ask', '더 궁금한 점', '크기')).toBe(false);
  });

  it('keeps an answer to the two values it was given for', () => {
    const found = (mock: number, real: number) =>
      explanationOf(config, 'ask', difference('더 궁금한 점', '높이', mock, real)) !== undefined;
    expect([found(54, 48), found(54, 20), found(60, 48)]).toEqual([true, false, false]);
  });

  it('takes the name of a place as it is printed, brackets included', () => {
    const line = { text: '[그림]', prop: '그림 선 굵기', mock: 2.4, real: 2, ...reason };
    const icon = difference('[그림]', '그림 선 굵기', 2.4, 2);
    expect(explanationOf({ allow: [line] }, 'ask', icon)).toBe(line);
  });

  it('keeps the reason on the row and names the lines nothing used', () => {
    const rows = [difference('더 궁금한 점', '높이', 54, 48), difference('보내기', '높이', 54, 48)];
    const { screens, unused } = judge(config, [{ name: 'ask', rows }]);
    expect(screens[0]?.rows.map(({ why }) => why)).toEqual(['읽기 대비', undefined]);
    expect(unused).toEqual(config.accept);
  });

  it('exits 0 with every difference explained, 1 with one open, 2 without an answer', () => {
    const open = difference('보내기', '높이', 54, 48);
    const screen = (rows: (typeof open)[], error?: string) => ({ name: 'ask', rows, error });
    expect(exitCodeOf([screen([])])).toBe(0);
    expect(exitCodeOf([screen([{ ...open, ...reason }])])).toBe(0);
    expect(exitCodeOf([screen([]), screen([open])])).toBe(1);
    expect(exitCodeOf([screen([open]), screen([], '열지 못함')])).toBe(2);
    expect(exitCodeOf([])).toBe(2);
  });

  it('takes a config with a reason and an Owner answer on every line', () => {
    expect(configProblems(config)).toEqual([]);
    expect(configProblems({ jobs: [job] })).toEqual([]);
  });

  const line = { text: '글', prop: '색', mock: '#1', real: '#2', ...reason };
  it.each([
    [
      'an allow line without the value it was given for',
      { jobs: [job], allow: [{ ...line, real: undefined }] },
      /실제 값/u,
    ],
    ['no job', { jobs: [] }, /견줄 화면/u],
    ['two jobs of one name', { jobs: [job, job] }, /같은 이름/u],
    ['a job with two screens', { jobs: [{ ...job, url: 'http://127.0.0.1' }] }, /하나만/u],
    ['a job without a width', { jobs: [{ ...job, width: undefined }] }, /폭/u],
    [
      'an allow line without an answer',
      { jobs: [job], allow: [{ ...line, answer: ' ' }] },
      /Owner 답/u,
    ],
    [
      'an accept line without a reason',
      { jobs: [job], accept: [{ prop: '색', mock: '#1', real: ['#2'], why: '', answer: '예' }] },
      /이유/u,
    ],
    [
      'an allow line for a prop that is not one',
      { jobs: [job], allow: [{ ...line, prop: '글꼴' }] },
      /prop/u,
    ],
    [
      'an allow line with a broken pattern',
      { jobs: [job], allow: [{ ...line, text: '(' }] },
      /정규식/u,
    ],
  ] as [string, Config, RegExp][])('refuses %s', (_, broken, problem) => {
    expect(configProblems(broken).join('\n')).toMatch(problem);
  });
});

describe('results', () => {
  it('go outside the repository or below its ignored folder', () => {
    const may = (directory: string) => mayHoldResults(directory, '/work/app');
    expect(['/tmp/out', '/work/app/.artifacts/tools/test/ask'].map(may)).toEqual([true, true]);
    expect(
      [
        '/work/app',
        '/work/app/.artifacts',
        '/work/app/apps/web/out',
        '/work/app/.artifacts-2/a',
      ].map(may),
    ).toEqual([false, false, false, false]);
  });

  it('say which places were not measured, and mark a text that was cut', () => {
    const text = '가'.repeat(50);
    const rows = [{ text, prop: '크기', mock: 17, real: 15 }];
    const screens = [{ name: 'ask', width: 390, rows }];
    expect(reportPage(screens, ['header', '.map'])).toContain('재지 않은 자리: header, .map');
    expect(reportPage(screens)).not.toContain('재지 않은 자리');
    expect(reportPage(screens)).toContain(`${'가'.repeat(40)}…<`);
    expect(reportText(screens)[1]).toContain(`${'가'.repeat(30)}… |`);
  });
});
