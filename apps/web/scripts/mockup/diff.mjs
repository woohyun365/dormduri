// The comparison of a mockup with the built screen: which letters are the same, which values differ, and which differences
// a reason and an Owner answer explain. Pure functions over the items measure.mjs returns.

/** Differences up to these many px are not reported: letters of another width move their neighbours by a little. */
export const TOLERANCE = { left: 12, gap: 6, height: 3, radius: 1 };
const SAME_LINE = 3;
const SAME_COLUMN = 160;
const JOIN_GAP = 9;
const SHAPE_REACH = { x: 24, y: 160 };

export const ONLY_MOCK = '시안에만';
export const ONLY_REAL = '실제에만';
const GAP = '간격';
/** What a row can differ in: the `prop` of a row and of an allow line. */
export const PROPS = [
  ONLY_MOCK,
  ONLY_REAL,
  '크기',
  '굵기',
  '색',
  '왼쪽',
  GAP,
  '바탕',
  '모서리',
  '높이',
  '테두리',
  '테두리 색',
  '그림 크기',
  '그림 선 굵기',
];
/** The props an accept line of each kind speaks for. */
const ACCEPT_PROPS = { 크기: ['크기'], 색: ['색', '바탕', '테두리 색'] };

const near = (first, second, distance) => Math.abs(first - second) <= distance;
const sameText = (text) => text.replace(/\s+/gu, '').replace(/[.…]+$/u, '');
const isLetters = ({ kind }) => kind === 'text' || kind === 'input';

/** Pieces of one line in one style count as one text: the two sides split their spans differently. */
export function joinPieces(items) {
  const sorted = [...items].sort((a, b) => (near(a.y, b.y, SAME_LINE) ? a.x - b.x : a.y - b.y));
  const joined = [];
  for (const item of sorted) {
    const last = joined.at(-1);
    if (last && continues(last, item)) {
      last.text += ` ${item.text}`;
      last.width = item.x + item.width - last.x;
    } else joined.push({ ...item });
  }
  return joined;
}

function continues(last, item) {
  const gap = item.x - (last.x + last.width);
  return (
    last.kind === 'text' &&
    item.kind === 'text' &&
    near(last.y, item.y, SAME_LINE) &&
    item.x >= last.x &&
    gap < JOIN_GAP &&
    ['size', 'weight', 'color'].every((key) => last[key] === item[key])
  );
}

/** Pairs equal texts; a text that is there twice goes to the one closest in size and place. */
export function pairTexts(mock, real) {
  const free = new Set(real);
  const pairs = [];
  const onlyMock = [];
  for (const item of mock) {
    const same = [...free].filter((other) => sameText(other.text) === sameText(item.text));
    const best = closest(same, (other) => textCost(item, other));
    if (!best) {
      onlyMock.push(item);
      continue;
    }
    free.delete(best);
    pairs.push({ mock: item, real: best });
  }
  return { pairs, onlyMock, onlyReal: [...free] };
}

const textCost = (a, b) =>
  Math.abs(a.size - b.size) * 30 + Math.abs(a.x - b.x) * 0.4 + Math.abs(a.y - b.y) * 0.3;

function closest(items, cost) {
  return items.reduce((best, item) => (best && cost(best) <= cost(item) ? best : item), undefined);
}

/** Every difference of the two screens as `{ text, prop, mock, real, note? }`. */
export function compareScreens(mock, real) {
  return [
    ...compareLetters(joinPieces(mock.filter(isLetters)), joinPieces(real.filter(isLetters))),
    ...compareShapes(mock, real, 'icon'),
    ...compareShapes(mock, real, 'image'),
    ...compareShapes(mock, real, 'line'),
    ...compareMarks(mock, real),
    ...compareShapes(mock, real, 'ground'),
  ];
}

const letterStyle = ({ size, weight }) => `${size}/${weight}`;

function compareLetters(mock, real) {
  const { pairs, onlyMock, onlyReal } = pairTexts(mock, real);
  return [
    ...onlyMock.map((item) => row(item.text, ONLY_MOCK, letterStyle(item), '없음')),
    ...onlyReal.map((item) => row(item.text, ONLY_REAL, '없음', letterStyle(item))),
    ...pairs.flatMap((pair, i) => [
      ...comparePair(pair),
      ...compareBox(pair, TOLERANCE.height),
      ...compareGap(pairs, i),
    ]),
  ];
}

const row = (text, prop, mock, real) => ({ text, prop, mock, real });

function comparePair({ mock, real }) {
  const rows = [];
  if (mock.size !== real.size) rows.push(row(mock.text, '크기', mock.size, real.size));
  if (mock.weight !== real.weight) rows.push(row(mock.text, '굵기', mock.weight, real.weight));
  if (mock.color !== real.color) rows.push(row(mock.text, '색', mock.color, real.color));
  if (!near(mock.x, real.x, TOLERANCE.left)) rows.push(row(mock.text, '왼쪽', mock.x, real.x));
  return rows;
}

// The filled or bordered box around the text: a button, a field, a panel.
function compareBox({ mock: { text, box: mock }, real: { box: real } }, heightRoom) {
  const rows = [];
  if (mock.fill !== real.fill) rows.push(row(text, '바탕', mock.fill, real.fill));
  if (mock.border !== real.border) rows.push(row(text, '테두리', mock.border, real.border));
  else if (mock.borderColor !== real.borderColor)
    rows.push(row(text, '테두리 색', mock.borderColor, real.borderColor));
  if (!mock.height || !real.height) return rows;
  if (!(isPill(mock) && isPill(real)) && !near(mock.radius, real.radius, TOLERANCE.radius))
    rows.push(row(text, '모서리', mock.radius, real.radius));
  if (!near(mock.height, real.height, heightRoom))
    rows.push(row(text, '높이', mock.height, real.height));
  return rows;
}

/** Round ends: from half of the height on, a larger radius draws the same shape. */
export const isPill = ({ radius, height }) => radius > 0 && radius * 2 >= height;

// The distance to the text right above in the same column, so that one moved text is one row and not every row below it.
function compareGap(pairs, index) {
  const { mock, real } = pairs[index];
  const above = pairs
    .slice(0, index)
    .findLast((pair) => near(pair.mock.x, mock.x, SAME_COLUMN) && pair.mock.y < mock.y - SAME_LINE);
  if (!above) return [];
  const gaps = [mock.y - above.mock.y, real.y - above.real.y];
  if (near(...gaps, TOLERANCE.gap)) return [];
  return [{ ...row(mock.text, GAP, ...gaps), note: `'${above.mock.text.slice(0, 12)}'에서` }];
}

const SHAPES = {
  icon: {
    name: '그림',
    same: (a, b) => a.width === b.width && a.strokeWidth === b.strokeWidth,
    describe: (item) => `${item.width}px ${item.color}`,
  },
  image: {
    name: '사진',
    same: (a, b) => near(a.width, b.width, 1) && near(a.height, b.height, 1),
    describe: (item) => `${item.width}×${item.height}px`,
  },
  line: {
    name: '선',
    same: (a, b) => a.height === b.height,
    describe: (item) => `${item.height}px ${item.color}`,
  },
  ground: { name: '바탕', same: () => true, describe: (item) => item.color },
};

// Check boxes, dots and the round grounds of icons: a small box without letters pairs with the closest one, and one px counts.
function compareMarks(mockItems, realItems) {
  const isMark = ({ kind }) => kind === 'mark';
  const free = new Set(realItems.filter(isMark));
  const label = ({ text }) => (text ? `[표시] ${text}` : '[표시]');
  const describe = ({ box }) => `${box.height}px ${box.fill}`;
  const rows = [];
  for (const item of mockItems.filter(isMark)) {
    const best = closest([...free].filter(inReach(item)), (other) => distance(item, other));
    if (!best) {
      rows.push(row(label(item), ONLY_MOCK, describe(item), '없음'));
      continue;
    }
    free.delete(best);
    rows.push(...compareBox({ mock: { text: label(item), box: item.box }, real: best }, 0));
  }
  for (const item of free) rows.push(row(label(item), ONLY_REAL, '없음', describe(item)));
  return rows;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const inReach = (item) => (other) =>
  near(item.x, other.x, SHAPE_REACH.x) && near(item.y, other.y, SHAPE_REACH.y);

// Icons, images and lines have no text to pair by. They pair in three rounds: all values equal, only the color differs,
// and (icons) the closest one left in the same column. What stays over is on one side only, so a different count is a difference too.
function compareShapes(mockItems, realItems, kind) {
  const shape = SHAPES[kind];
  const mock = mockItems.filter((item) => item.kind === kind);
  const free = new Set(realItems.filter((item) => item.kind === kind));
  const take = (left, allowed) => {
    const pairs = [];
    for (const item of [...left]) {
      const best = closest(
        [...free].filter((other) => allowed(item, other)),
        (other) => distance(item, other),
      );
      if (!best) continue;
      free.delete(best);
      left.delete(item);
      pairs.push([item, best]);
    }
    return pairs;
  };
  const label = (item) => (item.text ? `[${shape.name}] ${item.text}` : `[${shape.name}]`);

  const left = new Set(mock);
  take(left, (a, b) => shape.same(a, b) && a.color === b.color);
  const rows = take(left, shape.same).map(([a, b]) => row(label(a), '색', a.color, b.color));
  if (kind === 'icon')
    for (const [a, b] of take(left, (x, y) => inReach(x)(y))) {
      if (a.width !== b.width) rows.push(row(label(a), '그림 크기', a.width, b.width));
      if (a.strokeWidth !== b.strokeWidth)
        rows.push(row(label(a), '그림 선 굵기', a.strokeWidth, b.strokeWidth));
      if (a.color !== b.color) rows.push(row(label(a), '색', a.color, b.color));
    }
  for (const item of left) rows.push(row(label(item), ONLY_MOCK, shape.describe(item), '없음'));
  for (const item of free) rows.push(row(label(item), ONLY_REAL, '없음', shape.describe(item)));
  return rows;
}

const isFilled = (value) => typeof value === 'string' && value.trim() !== '';
const fullMatch = (pattern) => new RegExp(`^(?:${pattern})$`, 'u');

/** What is wrong with the config, in words; an empty list when it can be used. */
export function configProblems(config) {
  const problems = [];
  const say = (where, problem) => problems.push(`${where}: ${problem}`);
  const pattern = (where, key, value) => {
    try {
      fullMatch(value);
    } catch {
      say(where, `${key}가 정규식이 아닙니다`);
    }
  };
  const explained = (where, line) => {
    if (!isFilled(line.why)) say(where, '이유(why)가 없습니다');
    if (!isFilled(line.answer)) say(where, 'Owner 답(answer)이 없습니다');
  };

  const jobs = config.jobs ?? [];
  if (jobs.length === 0) say('jobs', '견줄 화면이 없습니다');
  const names = new Set();
  jobs.forEach((job, i) => {
    const where = `jobs ${job.name ?? i + 1}`;
    if (!isFilled(job.name) || /[/\\]/u.test(job.name))
      say(where, '이름(name)이 없거나 /가 있습니다');
    else if (names.has(job.name)) say(where, '같은 이름이 둘입니다');
    names.add(job.name);
    if (!Number.isInteger(job.width) || job.width <= 0) say(where, '폭(width)이 없습니다');
    if (!isFilled(job.mock)) say(where, '시안(mock)이 없습니다');
    if (['story', 'url', 'steps'].filter((key) => isFilled(job[key])).length !== 1)
      say(where, 'story, url, steps 가운데 하나만 적습니다');
  });
  (config.accept ?? []).forEach((line, i) => {
    const where = `accept ${i + 1}`;
    if (!Object.hasOwn(ACCEPT_PROPS, line.prop)) say(where, 'prop은 크기나 색입니다');
    if (line.mock === undefined || !Array.isArray(line.real) || line.real.length === 0)
      say(where, '시안 값(mock)과 우리 값의 목록(real)을 적습니다');
    explained(where, line);
  });
  (config.allow ?? []).forEach((line, i) => {
    const where = `allow ${i + 1}`;
    if (!isFilled(line.text)) say(where, '자리의 글(text)이 없습니다');
    else pattern(where, 'text', line.text);
    if (line.screen !== undefined) pattern(where, 'screen', line.screen);
    if (!PROPS.includes(line.prop)) say(where, `prop은 ${PROPS.join(', ')} 가운데 하나입니다`);
    explained(where, line);
  });
  return problems;
}

/** The accept or allow line that explains the difference of this screen, if there is one. */
export function explanationOf(config, screen, difference) {
  const accept = (config.accept ?? []).find(
    (line) =>
      ACCEPT_PROPS[line.prop].includes(difference.prop) &&
      line.mock === difference.mock &&
      line.real.includes(difference.real),
  );
  if (accept) return accept;
  return (config.allow ?? []).find(
    (line) =>
      line.prop === difference.prop &&
      fullMatch(line.text).test(difference.text) &&
      (line.screen === undefined || fullMatch(line.screen).test(screen)),
  );
}

/** Differences with their explanation, and the lines of the config that explained nothing. */
export function judge(config, screens) {
  const used = new Set();
  const judged = screens.map((screen) => ({
    ...screen,
    rows: screen.rows.map((difference) => {
      const line = explanationOf(config, screen.name, difference);
      if (line) used.add(line);
      return line ? { ...difference, why: line.why, answer: line.answer } : difference;
    }),
  }));
  const unused = [...(config.accept ?? []), ...(config.allow ?? [])].filter(
    (line) => !used.has(line),
  );
  return { screens: judged, unused };
}

export const unexplained = ({ rows }) => rows.filter(({ why }) => why === undefined);

/** 0: every difference is explained. 1: one is not. 2: a screen was not measured, so there is no answer. */
export function exitCodeOf(screens) {
  if (screens.length === 0 || screens.some(({ error }) => error)) return 2;
  return screens.some((screen) => unexplained(screen).length > 0) ? 1 : 0;
}
