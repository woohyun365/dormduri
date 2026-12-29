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
  type ShapeItem,
} from '../../scripts/mockup/diff.mjs';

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
  press: false,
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

  it('names what is on one side only', () => {
    expect(brief(compareScreens([letters('도움말')], [letters('고객센터')]))).toEqual([
      ['도움말', '시안에만', '17/400', '없음'],
      ['고객센터', '실제에만', '없음', '17/400'],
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
      ['[선]', '시안에만', '1px #e1e4ee', '없음'],
    ]);
  });
});

describe('shapes without letters', () => {
  it('names a check box by its size, corner, fill and border', () => {
    const round = mark({ height: 26, width: 26, radius: 13, fill: '#4353ff' }, 30);
    expect(brief(compareScreens([mark({ radius: 4 })], [round]))).toEqual([
      ['[표시]', '바탕', 'none', '#4353ff'],
      ['[표시]', '모서리', 4, 13],
      ['[표시]', '높이', 22, 26],
    ]);
    expect(compareScreens([mark()], [mark()])).toEqual([]);
  });

  it('counts one px of a small shape, and one that is missing', () => {
    expect(brief(compareScreens([mark()], [mark({ height: 23 })]))).toEqual([
      ['[표시]', '높이', 22, 23],
    ]);
    expect(brief(compareScreens([mark()], []))).toEqual([
      ['[표시]', '시안에만', '22px none', '없음'],
    ]);
  });

  it('names the ground of the page', () => {
    const ground = (color: string) => [shape('ground', { color })];
    expect(brief(compareScreens(ground('#ffffff'), ground('#f5f6fb')))).toEqual([
      ['[바탕]', '색', '#ffffff', '#f5f6fb'],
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
    allow: [{ screen: 'ask.*', text: '더 궁금한.*', prop: '높이', ...reason }],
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

  it.each([
    ['no job', { jobs: [] }, /견줄 화면/u],
    ['two jobs of one name', { jobs: [job, job] }, /같은 이름/u],
    ['a job with two screens', { jobs: [{ ...job, url: 'http://127.0.0.1' }] }, /하나만/u],
    ['a job without a width', { jobs: [{ ...job, width: undefined }] }, /폭/u],
    [
      'an allow line without an answer',
      { jobs: [job], allow: [{ text: '.*', prop: '색', why: '대비', answer: ' ' }] },
      /Owner 답/u,
    ],
    [
      'an accept line without a reason',
      { jobs: [job], accept: [{ prop: '색', mock: '#1', real: ['#2'], why: '', answer: '예' }] },
      /이유/u,
    ],
    [
      'an allow line for a prop that is not one',
      { jobs: [job], allow: [{ text: '글', prop: '글꼴', ...reason }] },
      /prop/u,
    ],
    [
      'an allow line with a broken pattern',
      { jobs: [job], allow: [{ text: '(', prop: '색', ...reason }] },
      /정규식/u,
    ],
  ] as [string, Config, RegExp][])('refuses %s', (_, broken, problem) => {
    expect(configProblems(broken).join('\n')).toMatch(problem);
  });
});
