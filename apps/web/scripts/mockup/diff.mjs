// The comparison of a mockup with the built screen: which letters are the same, which values differ, and which differences
// a reason and an Owner answer explain. Pure functions over the items measure.mjs returns.

/** Differences up to these many px are not reported: letters of another width move their neighbours by a little. */
export const TOLERANCE = { left: 12, width: 12, gap: 6, height: 3, radius: 1 };
const SAME_LINE = 3;
const SAME_COLUMN = 160;
const JOIN_GAP = 9;
const SHAPE_REACH = { x: 24, y: 160 };

export const ONLY_MOCK = '시안에만';
export const ONLY_REAL = '실제에만';
const GAP = '간격';
const TOP = '위쪽';
/** What a row can differ in: the `prop` of a row and of an allow line. */
export const PROPS = [
  ONLY_MOCK,
  ONLY_REAL,
  '크기',
  '굵기',
  '색',
  '왼쪽',
  TOP,
  GAP,
  '바탕',
  '모서리',
  '폭',
  '높이',
  '테두리',
  '테두리 색',
  '두께',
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
    ['size', 'weight', 'color', 'behind'].every((key) => last[key] === item[key]) &&
    sameBox(last.box, item.box)
  );
}

const sameBox = (a = {}, b = {}) => Object.keys({ ...a, ...b }).every((key) => a[key] === b[key]);

/**
 * Pairs equal texts. A text that is on each side once is the same text wherever it stands. One that is there more often goes
 * to the closest in size and place, after the place is moved by as much as the texts around it moved.
 */
export function pairTexts(mock, real) {
  const groups = Map.groupBy(mock, ({ text }) => sameText(text));
  const others = Map.groupBy(real, ({ text }) => sameText(text));
  const found = new Map();
  for (const [text, [first, ...more]] of groups) {
    const same = others.get(text) ?? [];
    if (more.length === 0 && same.length === 1) found.set(first, same[0]);
  }
  const anchors = [...found].map(([one, other]) => ({ mock: one, real: other }));
  for (const [text, items] of groups) {
    const same = others.get(text) ?? [];
    if (same.length === 0 || found.has(items[0])) continue;
    const place = placeOn(anchors, topOf(same) - topOf(items));
    const cost = (a, b) => {
      const { far, doubt } = place(a, b);
      return Math.abs(a.size - b.size) * 30 + Math.abs(a.x - b.x) * 0.4 + far * 0.3 + doubt;
    };
    for (const [one, other] of closestPairs(items, same, cost)) found.set(one, other);
  }
  const taken = new Set(found.values());
  return {
    pairs: mock
      .filter((item) => found.has(item))
      .map((item) => ({ mock: item, real: found.get(item) })),
    onlyMock: mock.filter((item) => !found.has(item)),
    onlyReal: real.filter((item) => !taken.has(item)),
  };
}

const topOf = (items) => Math.min(...items.map(({ y }) => y));

/**
 * How far an item is from the place it should have on the other screen: the paired text next to it tells how far down the
 * page that part moved (`fallback` when no text is paired). An item far from every paired text may stand by a text that is
 * gone, so it comes after one at the same place that has its own text beside it.
 */
function placeOn(pairs, fallback = 0) {
  const away = ({ mock }, item) => Math.abs(mock.y - item.y) + Math.abs(mock.x - item.x) * 0.1;
  return (item, other) => {
    const next = closest(pairs, (pair) => away(pair, item));
    const moved = next ? next.real.y - next.mock.y : fallback;
    return {
      far: Math.abs(item.y + moved - other.y),
      doubt: next ? Math.min(away(next, item), 100) * 0.05 : 0,
    };
  };
}

function closest(items, cost) {
  return items.reduce((best, item) => (best && cost(best) <= cost(item) ? best : item), undefined);
}

/** Pairs each item with one of the others, the closest pair of all first. */
function closestPairs(items, others, cost, allowed = () => true) {
  const candidates = items.flatMap((item) =>
    others
      .filter((other) => allowed(item, other))
      .map((other) => ({ item, other, cost: cost(item, other) })),
  );
  const taken = new Set();
  return candidates
    .sort((a, b) => a.cost - b.cost)
    .filter(({ item, other }) => {
      if (taken.has(item) || taken.has(other)) return false;
      taken.add(item).add(other);
      return true;
    })
    .map(({ item, other }) => [item, other]);
}

/** Every difference of the two screens as `{ text, prop, mock, real, note? }`. */
export function compareScreens(mock, real) {
  const letters = pairTexts(joinPieces(mock.filter(isLetters)), joinPieces(real.filter(isLetters)));
  const place = placeOn(letters.pairs);
  return [
    ...compareLetters(letters),
    ...Object.keys(SHAPES).flatMap((kind) => compareShapes(mock, real, kind, place)),
  ];
}

const letterStyle = ({ size, weight, color, x, box }) =>
  `${size}/${weight} ${color}, 왼쪽 ${x}${box.fill === 'none' ? '' : `, 바탕 ${box.fill}`}`;

function compareLetters({ pairs, onlyMock, onlyReal }) {
  return [
    ...onlyMock.map((item) => row(item.text, ONLY_MOCK, letterStyle(item), '없음')),
    ...onlyReal.map((item) => row(item.text, ONLY_REAL, '없음', letterStyle(item))),
    ...pairs.flatMap((pair, i) => [
      ...comparePair(pair),
      ...compareBox(pair),
      ...compareGap(pairs, i),
    ]),
    ...compareBands(pairs),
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
function compareBox({ mock: { text, box: mock }, real: { box: real } }) {
  const rows = [];
  if (mock.fill !== real.fill) rows.push(row(text, '바탕', mock.fill, real.fill));
  if (mock.border !== real.border) rows.push(row(text, '테두리', mock.border, real.border));
  if (mock.borderColor !== real.borderColor)
    rows.push(row(text, '테두리 색', mock.borderColor, real.borderColor));
  if (!mock.height || !real.height) return rows;
  if (!(isPill(mock) && isPill(real)) && !near(mock.radius, real.radius, TOLERANCE.radius))
    rows.push(row(text, '모서리', mock.radius, real.radius));
  if (!near(mock.width, real.width, TOLERANCE.width))
    rows.push(row(text, '폭', mock.width, real.width));
  if (!near(mock.height, real.height, TOLERANCE.height))
    rows.push(row(text, '높이', mock.height, real.height));
  return rows;
}

/** Round ends: from half of the height on, a larger radius draws the same shape. */
export const isPill = ({ radius, height }) => radius > 0 && radius * 2 >= height;

// The color under letters that stand in no box: a band across the page, a picture. One row for each pair of colors.
function compareBands(pairs) {
  const shown = ({ behind }) => behind ?? '그림이나 투명도';
  const seen = new Set();
  return pairs.flatMap(({ mock, real }) => {
    const colors = [shown(mock), shown(real)];
    if (mock.box.fill !== 'none' || real.box.fill !== 'none' || colors[0] === colors[1]) return [];
    if (seen.has(colors.join())) return [];
    seen.add(colors.join());
    return [row(mock.text, '바탕', ...colors)];
  });
}

// The distance to the text right above in the same column, so that one moved text is one row and not every row below it.
// The first text of a column has none above it and is compared by its place on the page.
function compareGap(pairs, index) {
  const { mock, real } = pairs[index];
  const above = pairs
    .slice(0, index)
    .findLast((pair) => near(pair.mock.x, mock.x, SAME_COLUMN) && pair.mock.y < mock.y - SAME_LINE);
  if (!above)
    return near(mock.y, real.y, TOLERANCE.gap) ? [] : [row(mock.text, TOP, mock.y, real.y)];
  const gaps = [mock.y - above.mock.y, real.y - above.real.y];
  if (near(...gaps, TOLERANCE.gap)) return [];
  return [{ ...row(mock.text, GAP, ...gaps), note: `'${above.mock.text.slice(0, 12)}'에서` }];
}

const boxValue = (key) => (item) => item.box[key];
// What each shape without letters can differ in: `[prop, value, room]`. The left edge comes on top.
const COLOR = ['색', ({ color }) => color];
const SHAPES = {
  icon: {
    name: '그림',
    values: [
      ['그림 크기', ({ width }) => width],
      ['그림 선 굵기', ({ strokeWidth }) => strokeWidth],
      COLOR,
    ],
  },
  image: {
    name: '사진',
    values: [
      ['폭', ({ width }) => width, 1],
      ['높이', ({ height }) => height, 1],
    ],
  },
  line: {
    name: '선',
    values: [
      ['두께', ({ height }) => height],
      ['폭', ({ width }) => width, TOLERANCE.width],
      COLOR,
    ],
  },
  column: { name: '세로선', values: [['두께', ({ height }) => height], COLOR] },
  // Check boxes, dots and the round grounds of icons: one px counts.
  mark: {
    name: '표시',
    values: [
      ['바탕', boxValue('fill')],
      ['테두리', boxValue('border')],
      ['테두리 색', boxValue('borderColor')],
      ['모서리', boxValue('radius'), TOLERANCE.radius],
      ['폭', boxValue('width')],
      ['높이', boxValue('height')],
    ],
    alike: (prop, a, b) => prop === '모서리' && isPill(a.box) && isPill(b.box),
  },
  ground: { name: '바탕', values: [COLOR] },
};

// Icons, images, lines and marks pair by the text they stand in: the same text first, then a text that holds the other. Two
// different texts never pair. Those without a text pair by their place, moved by as much as the text next to them moved, and
// those that are left by their values and then by what is near. The rounds only choose the pairs: every pair names all that
// differs, so an answer to one value does not hide another. Their place down the page is not compared.
function compareShapes(mockItems, realItems, kind, place) {
  const { name, values, alike = () => false } = SHAPES[kind];
  const left = new Set(mockItems.filter((item) => item.kind === kind));
  const free = new Set(realItems.filter((item) => item.kind === kind));
  const pairs = [];

  const cost = (a, b) => {
    const { far, doubt } = place(a, b);
    return Math.hypot(a.x - b.x, far) + Math.abs(a.width - b.width) * 0.1 + doubt;
  };
  const take = (allowed) => {
    for (const [a, b] of closestPairs([...left], [...free], cost, allowed)) {
      left.delete(a);
      free.delete(b);
      pairs.push([a, b]);
    }
  };
  const differs = ([prop, value, room = 0], a, b) => {
    const [one, other] = [value(a), value(b)];
    if (alike(prop, a, b)) return false;
    return typeof one === 'number' ? !near(one, other, room) : one !== other;
  };
  const same = (a, b) => !values.some((value) => differs(value, a, b));
  const inColumn = (a, b) => near(a.x, b.x, SHAPE_REACH.x);
  const inReach = (a, b) => inColumn(a, b) && place(a, b).far <= SHAPE_REACH.y;
  const inPlace = (a, b) => near(a.x, b.x, TOLERANCE.left) && place(a, b).far <= TOLERANCE.gap;
  const sameLabel = (a, b) => a.text !== '' && sameText(a.text) === sameText(b.text);
  const related = (a, b) => {
    const [one, other] = [sameText(a.text), sameText(b.text)];
    return one.includes(other) || other.includes(one);
  };
  const labelled = (a, b) => a.text !== '' && b.text !== '' && related(a, b);

  take((a, b) => sameLabel(a, b) && inColumn(a, b));
  take((a, b) => sameLabel(a, b) && same(a, b));
  take((a, b) => labelled(a, b) && inReach(a, b));
  take((a, b) => related(a, b) && inPlace(a, b));
  take((a, b) => related(a, b) && same(a, b));
  take((a, b) => related(a, b) && inReach(a, b));

  const label = ({ text }) => (text ? `[${name}] ${text}` : `[${name}]`);
  const describe = (item) =>
    [...values.map(([prop, value]) => `${prop} ${value(item)}`), `왼쪽 ${item.x}`].join(', ');
  return [
    ...pairs.flatMap(([a, b]) => [
      ...values
        .filter((value) => differs(value, a, b))
        .map(([prop, value]) => row(label(a), prop, value(a), value(b))),
      ...(near(a.x, b.x, TOLERANCE.left) ? [] : [row(label(a), '왼쪽', a.x, b.x)]),
    ]),
    ...[...left].map((item) => row(label(item), ONLY_MOCK, describe(item), '없음')),
    ...[...free].map((item) => row(label(item), ONLY_REAL, '없음', describe(item))),
  ];
}

const isFilled = (value) => typeof value === 'string' && value.trim() !== '';
const fullMatch = (pattern) => new RegExp(`^(?:${pattern})$`, 'u');
const isValue = (value) => typeof value === 'number' || isFilled(value);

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
    if (!isValue(line.mock) || !isValue(line.real))
      say(where, '답을 받은 시안 값(mock)과 실제 값(real)을 적습니다');
    explained(where, line);
  });
  return problems;
}

/**
 * The accept or allow line that explains the difference of this screen, if there is one. Both name the two values: an
 * answer to one difference does not speak for another value that comes later.
 */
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
      line.mock === difference.mock &&
      line.real === difference.real &&
      (line.text === difference.text || fullMatch(line.text).test(difference.text)) &&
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
