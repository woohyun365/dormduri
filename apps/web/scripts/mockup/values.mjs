// Value rules of the mockup tools: token values from the generated style sheet, contrast, and what a mockup uses outside
// the tokens. Pure functions: the browser part is in browser.mjs and measure.mjs.

import { isPill } from './diff.mjs';

const THEME_BLOCK = /@theme \{([^}]*)\}/u;
const PALETTE_BLOCKS = {
  light: /\[data-palette='light'\] \{([^}]*)\}/u,
  dark: /\[data-palette='dark'\] \{([^}]*)\}/u,
};
// `--text-body: …` is a value; `--text-body--line-height: …` belongs to it and is not one of its own.
const DECLARATION = /--(color|text|radius)-([a-z0-9]+(?:-[a-z0-9]+)*):\s*([^;]+);/gu;

function declarations(css, block, where) {
  const body = block.exec(css)?.[1];
  if (body === undefined) throw new Error(`token CSS에서 ${where} 묶음을 찾지 못했습니다.`);
  return [...body.matchAll(DECLARATION)].map(([, kind, name, value]) => ({
    kind,
    name,
    value: value.trim(),
  }));
}

const pixels = (value) => (value.endsWith('rem') ? 16 : 1) * Number.parseFloat(value);

/** Colors, letter sizes and radii (px) of one palette, read from tokens.generated.css. */
export function readTokens(css, palette = 'light') {
  if (!(palette in PALETTE_BLOCKS)) throw new Error(`palette는 light나 dark입니다: ${palette}`);
  const theme = declarations(css, THEME_BLOCK, '@theme');
  const overrides = declarations(css, PALETTE_BLOCKS[palette], palette);
  const colors = new Map(
    [...theme, ...overrides]
      .filter(({ kind }) => kind === 'color')
      .map(({ name, value }) => [name, value.toLowerCase()]),
  );
  const lengths = (wanted) =>
    theme
      .filter(({ kind }) => kind === wanted)
      .map(({ name, value }) => ({ name, value: pixels(value) }));
  return {
    colors: [...colors].map(([name, value]) => ({ name, value })),
    sizes: lengths('text'),
    radii: lengths('radius'),
  };
}

const channels = (hex) =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

/** `#rrggbb` as is; `#rrggbb/0.50` laid over an opaque color. */
export function over(color, behind) {
  const [hex, alpha] = color.split('/');
  if (alpha === undefined) return hex;
  const share = Number(alpha);
  const below = channels(behind);
  const mixed = channels(hex).map((value, i) => Math.round(value * share + below[i] * (1 - share)));
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex) {
  const [red, green, blue] = channels(hex)
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio of two opaque `#rrggbb` colors. */
export function contrast(first, second) {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG 1.4.3: 3 for large letters (24px, or 18.66px bold), 4.5 for the rest. */
export function requiredContrast(size, weight) {
  return size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
}

export function nearestLength(tokens, value) {
  return nearest(tokens, (token) => Math.abs(token.value - value));
}

export function nearestColor(tokens, hex) {
  const wanted = channels(hex);
  return nearest(tokens, (token) =>
    channels(token.value).reduce((sum, value, i) => sum + Math.abs(value - wanted[i]), 0),
  );
}

function nearest(tokens, distance) {
  return tokens.reduce((best, token) => (distance(token) < distance(best) ? token : best));
}

/** WCAG 2.5.8, px. */
const MIN_TARGET = 24;

// Two decimals, cut and not rounded: 4.496 is not shown as 4.5 next to a limit it fails.
const shown = (ratio) => (Math.floor(ratio * 100) / 100).toFixed(2);

/**
 * `closest` in a finding is the closest letter color that is readable on the same background.
 *
 * What the mockups use that the tokens or the reading limits do not hold. `screens` is `[{ name, items }]` with the items
 * measure.mjs returns. Only `contrast` fails the check; the rest is for the person who decides.
 */
export function checkMockups(screens, tokens) {
  const groups = {
    contrast: new Map(),
    unmeasured: new Map(),
    targets: new Map(),
    sizes: new Map(),
    colors: new Map(),
    radii: new Map(),
    parts: new Map(),
  };
  const add = (group, key, screen, example) => {
    const found = groups[group].get(key) ?? { screens: new Set(), examples: new Set() };
    found.screens.add(screen);
    if (example) found.examples.add(example.slice(0, 16));
    groups[group].set(key, found);
  };
  const letters = tokens.colors.filter(({ name }) => name.startsWith('fg-'));

  for (const { name, items } of screens)
    for (const item of items) {
      const { box } = item;
      if (box?.radius && !isPill(box) && !has(tokens.radii, box.radius))
        add('radii', `${box.radius}px`, name, item.text);
      if (item.kind === 'target' && Math.min(item.width, item.height) < MIN_TARGET)
        add('targets', `${item.width}×${item.height}px`, name, item.text);
      checkColors(item, name);
      if (item.kind !== 'text' && item.kind !== 'input') continue;
      checkLetters(item, name);
      checkPart(item, name);
    }

  // Every color but the letters', which look for a readable one: fills, borders, lines, icons and the ground.
  function checkColors({ kind, text, color, box }, name) {
    const drawn = [
      ['바탕', box?.fill],
      ['테두리', box?.borderColor],
      ['그림', kind === 'icon' && color],
      ['선', (kind === 'line' || kind === 'column') && color],
      ['화면 바탕', kind === 'ground' && color],
    ];
    for (const [part, value] of drawn) {
      if (!value || value === 'none') continue;
      const [hex] = value.split('/');
      if (has(tokens.colors, hex)) continue;
      const token = nearestColor(tokens.colors, hex);
      add('colors', `${part} ${hex} (가장 가까운 token: ${token.name} ${token.value})`, name, text);
    }
  }

  function checkLetters(item, name) {
    if (!has(tokens.sizes, item.size)) {
      const token = nearestLength(tokens.sizes, item.size);
      const key = `${item.size}px (가장 가까운 token: ${token.name} ${token.value}px)`;
      add('sizes', key, name, item.text);
    }
    if (item.color === 'none') {
      add('unmeasured', '색 없이 바탕 그림으로 칠한 글', name, item.text);
      return;
    }
    const [hex] = item.color.split('/');
    const limit = requiredContrast(item.size, item.weight);
    const readable = letters.filter(
      ({ value }) => item.behind !== null && contrast(value, item.behind) >= limit,
    );
    const token = nearestColor(readable.length > 0 ? readable : letters, hex);
    const closest = `가장 가까운 token: ${token.name} ${token.value}`;
    if (!has(tokens.colors, hex)) add('colors', `글자 ${hex} (${closest})`, name, item.text);
    if (item.behind === null) {
      add('unmeasured', '그림, 그라디언트, 투명도 위의 글', name, item.text);
      return;
    }
    const ratio = contrast(over(item.color, item.behind), item.behind);
    if (ratio < limit) {
      const key = `${item.color}, 바탕 ${item.behind}: 대비 ${shown(ratio)}, 기준 ${limit} (${closest})`;
      add('contrast', key, name, item.text);
    }
  }

  function checkPart({ kind, box, height, size, weight }, name) {
    const type = `글자 ${size}/${weight}`;
    if (kind === 'input') {
      add('parts', `입력 칸 높이 ${box.height || height}, 모서리 ${box.radius}, ${type}`, name);
      return;
    }
    if (box.fill === 'none') return;
    // A mockup may draw its buttons as plain boxes, so the shape counts and not the element.
    const looksPressed = box.height >= 36 && box.height <= 76 && box.width > 56;
    if (looksPressed)
      add('parts', `단추 ${box.fill} 높이 ${box.height}, 모서리 ${box.radius}, ${type}`, name);
  }

  return Object.fromEntries(
    Object.entries(groups).map(([group, found]) => [
      group,
      [...found]
        .map(([value, entry]) => ({
          value,
          screens: [...entry.screens],
          examples: [...entry.examples],
        }))
        .sort((a, b) => b.screens.length - a.screens.length),
    ]),
  );
}

const has = (tokens, value) => tokens.some((token) => token.value === value);
