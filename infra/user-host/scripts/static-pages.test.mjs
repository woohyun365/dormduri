import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

// The pages nginx serves without the Web: they must render with the Web down, so each is one file that asks the
// browser for nothing else. infra/user-host/README.md ("정적 안내 화면") owns the rules; the wording is checked by a
// person against local nginx screenshots, so this test does not copy it.
const htmlDir = resolve(import.meta.dirname, '../ingress/html');
const pages = {
  'coming-soon.html': { links: ['/'] },
  'maintenance.html': { links: [] },
  'unavailable.html': { links: [''] },
  'not-found.html': { links: ['/'] },
  'too-many-requests.html': { links: [''] },
};
const maxBytes = 32 * 1024;

const read = (name) => readFileSync(resolve(htmlDir, name), 'utf8');
const styleOf = (html) =>
  [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/giu)].map((match) => match[1]);
const visibleText = (html) =>
  html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

// Start tags with their attributes, whatever the quotes; a quoted value may hold `>`.
const startTags = (html) =>
  [...html.matchAll(/<([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/giu)].map((match) => ({
    element: match[1].toLowerCase(),
    attributes: [
      ...match[2].matchAll(/([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu),
    ].map((attr) => ({
      name: attr[1].toLowerCase(),
      value: attr[2] ?? attr[3] ?? attr[4] ?? '',
    })),
  }));
const linksOf = (html) =>
  startTags(html)
    .filter((tag) => tag.element === 'a')
    .map((tag) => tag.attributes.find((attr) => attr.name === 'href')?.value);

// The pages may use only what is listed here, and nothing listed asks the browser for anything: no script, no other
// file, no at-rule, no fetching attribute or CSS function. The one image is an inline PNG in <img src>; an <a href> is navigation,
// judged by the link rule. To use another element, attribute or CSS function, first check that it fetches nothing,
// then add it here.
const allowedElements = new Set([
  ...['html', 'head', 'meta', 'title', 'style', 'body', 'main', 'div', 'h1', 'p', 'br', 'a', 'img'],
  ...['svg', 'g', 'path', 'circle'],
]);
const allowedAttributes = new Set([
  ...['lang', 'charset', 'name', 'content', 'class', 'href', 'src', 'alt', 'width', 'height'],
  ...['role', 'aria-label', 'viewbox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap'],
  ...['stroke-linejoin', 'transform', 'd', 'cx', 'cy', 'r'],
]);
const allowedCssFunctions = new Set([
  ...['rgb', 'rgba', 'radial-gradient', 'linear-gradient', 'calc', 'min', 'max', 'clamp', 'var'],
]);
const inlinePng = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/u;

function disallowed(html) {
  const found = [];
  for (const { element, attributes } of startTags(html)) {
    if (!allowedElements.has(element)) found.push(`<${element}>`);
    for (const { name, value } of attributes) {
      if (!allowedAttributes.has(name)) found.push(`${element} ${name}`);
      else if (name === 'href' && element !== 'a') found.push(`${element} href`);
      else if (name === 'src' && !(element === 'img' && inlinePng.test(value)))
        found.push(`${element} src="${value.slice(0, 40)}"`);
    }
  }
  for (const css of styleOf(html)) {
    if (css.includes('\\')) found.push('CSS escape');
    for (const rule of css.matchAll(/@[\w-]+/gu)) found.push(rule[0]);
    for (const call of css.matchAll(/([\w-]+)\s*\(/gu)) {
      if (!allowedCssFunctions.has(call[1].toLowerCase())) found.push(`${call[1]}()`);
    }
  }
  for (const url of html.matchAll(/url\s*\(/giu)) found.push(url[0]);
  for (const address of html.matchAll(/(?:https?:)?\/\/[\w.-]+\.[a-z]{2,}/giu))
    found.push(address[0]);
  return found;
}

test('the allowlist check finds each kind of fetch or script and passes a self-contained page', () => {
  const fetching = [
    '<link rel="stylesheet" href="/x.css">',
    '<script src="/x.js"></script>',
    '<style>@import "x.css";</style>',
    '<style>@font-face { font-family: X; }</style>',
    '<style>.a { background-image: image-set("/bg.png" 1x); }</style>',
    '<style>.a { background: u\\72l(/bg.png); }</style>',
    '<img src="/logo.png" alt="">',
    '<img src="#" alt="">',
    '<img src="data:image/svg+xml;base64,AA==" alt="">',
    '<img src="https://cdn.example.com/a.png" alt="">',
    '<img src="data:image/png;base64,AA==" srcset="data:image/png;base64,AA== 1x, /logo-2x.png 2x" alt="">',
    "<img src='/x.png' alt=''>",
    '<img src=/x.png alt="">',
    '<a ping="#a /t" href="/">x</a>',
    '<svg><use href="/sprite.svg#a"></use></svg>',
    '<svg><g fill="url(/p.svg#g)"></g></svg>',
    '<div style="background: red"></div>',
    '<body onload="go()"></body>',
    '<meta http-equiv="refresh" content="0; url=/x">',
    '<iframe></iframe>',
    '<p>//cdn.example.com</p>',
  ];
  for (const sample of fetching) {
    assert.notDeepEqual(disallowed(sample), [], sample);
  }
  const selfContained =
    '<style>.a { background: radial-gradient(rgb(1 2 3 / 20%), transparent) }</style>' +
    '<img src="data:image/png;base64,AA==" alt=""><svg role="img" aria-label="a > b"><g fill="none">' +
    '<path d="M0 0 H1"/></g></svg><a href="/">home</a><a href="">again</a>';
  assert.deepEqual(disallowed(selfContained), []);
});

for (const [name, expected] of Object.entries(pages)) {
  test(`${name} is one self-contained, unindexed Korean page`, () => {
    assert.ok(
      statSync(resolve(htmlDir, name)).size <= maxBytes,
      `${name} exceeds ${maxBytes} bytes`,
    );
    const html = read(name);
    assert.match(html, /^<!doctype html>/iu);
    assert.match(html, /<html\b[^>]*\blang="ko"/u);
    assert.match(html, /<meta charset="utf-8"/iu);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1"/u);
    assert.match(html, /<meta name="robots" content="noindex"/u);
    // Web 화면과 같은 `돔두리 | <화면>` 탭 제목(apps/web root layout의 title template, #707).
    assert.match(html, /<title>돔두리 \| [^<]+<\/title>/u);
    assert.equal(styleOf(html).length, 1, 'one <style> block');
    assert.equal([...html.matchAll(/<h1\b/giu)].length, 1, 'one heading');
    assert.match(html, /<img\b[^>]*\bsrc="data:image\/png;base64,[^"]+"[^>]*\balt=""/u);
    assert.match(html, /<svg\b[^>]*\brole="img"[^>]*\baria-label="돔두리"/u);
    assert.deepEqual(disallowed(html), []);
  });

  test(`${name} links only where its screen needs to`, () => {
    assert.deepEqual(linksOf(read(name)), expected.links);
  });

  test(`${name} shows no status codes or server words`, () => {
    assert.doesNotMatch(visibleText(read(name)), /\b(?:5\d\d|404)\b|nginx|upstream|단계/iu);
  });
}

test('the pages share one design', () => {
  const [first, ...rest] = Object.keys(pages).map((name) => styleOf(read(name))[0]);
  for (const style of rest) assert.equal(style, first);
});

// After the Auth opening only the features after login stay coming-soon: the page says sign-up, login and the account
// are open now and the rest opens later.
test('the coming-soon page says the feature opens soon while sign-up, login and the account are open', () => {
  const text = visibleText(read('coming-soon.html'));
  assert.match(text, /이 기능은 곧 열려요/u);
  assert.match(text, /가입·로그인과 계정 관리를 쓸 수 있어요/u);
  assert.doesNotMatch(text, /가입과 로그인은 곧 열려요/u);
});

// ingress가 허용 목록 밖 주소에 내보내는 404 화면은 production에서 Web의 404 화면을 대신하므로 탭 제목이 같아야 한다.
test('not-found.html has the tab title of the Web 404 screen', () => {
  const copy = readFileSync(
    resolve(import.meta.dirname, '../../../apps/web/src/screens/not-found/model/notFoundCopy.ts'),
    'utf8',
  );
  const title = /^\s*title: '([^']+)',$/mu.exec(copy)?.[1];
  assert.ok(title, 'the Web 404 copy has a title');
  assert.match(read('not-found.html'), new RegExp(`<title>돔두리 \\| ${title}</title>`, 'u'));
});

// 색·손글씨 글자·곰 mark는 Web 원본의 사본이다(infra/user-host/README.md "정적 안내 화면"). 원본과 대응은
// static-page-sources.json(ingress image 입력 밖)에 있고, 원본이 바뀌면 사본을 다시 만들 때까지 아래 test가 실패한다.
const repoRoot = resolve(import.meta.dirname, '../../..');
const sources = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'static-page-sources.json'), 'utf8'),
);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Landing 어두운 palette의 색 token: `[data-palette='dark']`가 덮은 값, 덮지 않은 token은 `@theme` 기본값.
function darkPalette(css) {
  const block = (selector) => {
    const start = css.indexOf(`\n${selector} {\n`);
    assert.ok(start >= 0, `${selector} block`);
    const body = css.slice(start, css.indexOf('\n}\n', start));
    return Object.fromEntries(
      [...body.matchAll(/^\s*(--color-[\w-]+):\s*([^;]+);$/gmu)].map((match) => [
        match[1],
        match[2],
      ]),
    );
  };
  return { ...block('@theme'), ...block("[data-palette='dark']") };
}

test('the page colors are the Landing dark palette tokens recorded for them', () => {
  const palette = darkPalette(readFileSync(resolve(repoRoot, sources.palette.source), 'utf8'));
  const style = styleOf(read('not-found.html'))[0];
  const colors = [...new Set(style.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/gu))].sort();
  assert.deepEqual(
    colors,
    Object.keys(sources.palette.colors).sort(),
    'every page color is recorded',
  );
  for (const [color, token] of Object.entries(sources.palette.colors)) {
    const name = typeof token === 'string' ? token : token.token;
    const value = palette[name];
    assert.match(value ?? '', /^#[0-9a-f]{6}$/u, `${name} is an opaque palette color`);
    const [red, green, blue] = [1, 3, 5].map((index) =>
      Number.parseInt(value.slice(index, index + 2), 16),
    );
    const expected =
      typeof token === 'string' ? value : `rgb(${red} ${green} ${blue} / ${token.alpha})`;
    assert.equal(
      color,
      expected,
      `${color} must be ${name}${typeof token === 'string' ? '' : ` at ${token.alpha}`}`,
    );
  }
});

// The lettering drawing: the svg·g·path·circle elements in order with the attributes that decide the shape, and the paint
// each element declares. The Web source paints with Tailwind `stroke-*`·`fill-*` utilities (a palette token, `current` or
// `none`); the page copy with `stroke`·`fill` attributes and class rules in its <style>, whose colors read back to tokens
// through the recorded palette. JSX camelCase names and `{15}` values read the same as the HTML copy.
const SHAPE_ATTRIBUTES = new Set([
  'view-box',
  'd',
  'cx',
  'cy',
  'r',
  'transform',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
]);
const PALETTE_TOKENS = Object.fromEntries(
  Object.entries(sources.palette.colors).filter(([, token]) => typeof token === 'string'),
);
const attributesOf = (text) =>
  Object.fromEntries(
    [...text.matchAll(/([A-Za-z-]+)=(?:"([^"]*)"|\{([^}]*)\})/gu)].map(
      ([, key, quoted, braced]) => [
        key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`),
        (quoted ?? braced).replace(/\s+/gu, ' ').trim(),
      ],
    ),
  );
const utilityPaint = (attributes) =>
  Object.fromEntries(
    (attributes['class-name'] ?? '')
      .split(' ')
      .map((name) => /^(stroke|fill)-(.+)$/u.exec(name))
      .filter(Boolean)
      .map(([, property, value]) => [
        property,
        { none: 'none', current: 'currentColor' }[value] ?? `--color-${value}`,
      ]),
  );
const stylePaint = (style) => {
  const rules = Object.fromEntries(
    [...style.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/gu)].map(([, name, body]) => [
      name,
      Object.fromEntries(
        [...body.matchAll(/(?:^|[\s;])(stroke|fill):\s*([^;]+);/gu)].map(([, property, value]) => [
          property,
          value.trim(),
        ]),
      ),
    ]),
  );
  // A class rule wins over a presentation attribute, as in SVG.
  return (attributes) => {
    const paint = Object.fromEntries(
      ['stroke', 'fill']
        .filter((property) => attributes[property])
        .map((property) => [property, attributes[property]]),
    );
    for (const name of (attributes.class ?? '').split(' ')) Object.assign(paint, rules[name] ?? {});
    return Object.fromEntries(
      Object.entries(paint).map(([property, value]) => [property, PALETTE_TOKENS[value] ?? value]),
    );
  };
};
function letteringDrawing(svg, paintOf) {
  return [...svg.matchAll(/<(\/?)(svg|g|path|circle)\b([^>]*?)\/?>/gu)].map(
    ([, close, name, text]) => {
      if (close) return `/${name}`;
      const attributes = attributesOf(text);
      const shape = Object.entries(attributes)
        .filter(([key]) => SHAPE_ATTRIBUTES.has(key))
        .map(([key, value]) => `${key}=${value}`);
      const paint = Object.entries(paintOf(attributes))
        .sort()
        .map(([property, value]) => `${property}:${value}`);
      return [name, ...shape, ...paint].join(' ');
    },
  );
}
const svgOf = (text, opening) => {
  const start = text.indexOf(opening);
  assert.ok(start >= 0, `no ${opening}`);
  return text.slice(start, text.indexOf('</svg>', start) + '</svg>'.length);
};

test('the page lettering is the BrandLogo SVG drawing', () => {
  const lettering = letteringDrawing(
    svgOf(readFileSync(resolve(repoRoot, sources.lettering.source), 'utf8'), '<svg'),
    utilityPaint,
  );
  assert.ok(
    lettering.some((item) => item.startsWith('path ')),
    'BrandLogo has SVG paths',
  );
  assert.ok(
    lettering.some((item) => item.startsWith('circle ')),
    'BrandLogo has the dot',
  );
  assert.ok(
    lettering.some((item) => item.includes('stroke:--color-')),
    'BrandLogo paints a group',
  );
  for (const name of Object.keys(pages)) {
    const html = read(name);
    assert.deepEqual(
      letteringDrawing(svgOf(html, '<svg class="lettering"'), stylePaint(styleOf(html)[0])),
      lettering,
      name,
    );
  }
});

test('the page bear mark is the recorded copy of the Web logo mark', () => {
  assert.equal(
    sha256(readFileSync(resolve(repoRoot, sources.mark.source))),
    sources.mark.sourceSha256,
    'the Web logo mark changed: make the copy again (infra/user-host/README.md 정적 안내 화면) and record both digests',
  );
  for (const name of Object.keys(pages)) {
    const marks = [...read(name).matchAll(/src="data:image\/png;base64,([^"]+)"/gu)].map(
      (match) => match[1],
    );
    assert.equal(marks.length, 1, `${name} has one bear mark`);
    assert.equal(sha256(Buffer.from(marks[0], 'base64')), sources.mark.copySha256, name);
  }
});
