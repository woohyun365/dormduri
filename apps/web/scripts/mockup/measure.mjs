/* global document, getComputedStyle, innerHeight, innerWidth, Node, NodeFilter, scrollY */

/**
 * Reads the letters, fields, pictures, lines, small marks and places to press of the open page with the values the browser computed. It runs inside
 * the page (`page.evaluate(measureScreen)`), so it may not use anything outside its own body.
 */
export function measureScreen() {
  const MIN_LINE_LENGTH = 12;
  const MAX_LINE_THICKNESS = 3;
  const BOX_DEPTH = 4;
  const MARK_SIZE = { min: 4, max: 64 };
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

  // The browser paints the colors one over the other on one pixel, so every CSS color form and alpha reads the same way.
  function paint(colors) {
    canvas.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
    }
    const [red, green, blue, alpha] = canvas.getImageData(0, 0, 1, 1).data;
    const hex = [red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('');
    return { hex: `#${hex}`, alpha: alpha / 255 };
  }
  function colorOf(value) {
    if (!value || value === 'none') return 'none';
    const { hex: painted, alpha } = paint([value]);
    if (alpha === 0) return 'none';
    // A see-through pixel comes back rounded, so its channels are read from the computed text when it holds them.
    const channels = /^rgba\((\d+), (\d+), (\d+), [\d.]+\)$/u.exec(value)?.slice(1);
    const hex = channels ? paint([`rgb(${channels.join(' ')})`]).hex : painted;
    return alpha > 0.995 ? hex : `${hex}/${alpha.toFixed(2)}`;
  }

  const oneLine = (text) => (text ?? '').replace(/\s+/gu, ' ').trim();
  const place = (rect) => ({
    x: Math.round(rect.left),
    y: Math.round(rect.top + scrollY),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  });
  function* upward(element) {
    for (let node = element; node; node = node.parentElement) yield node;
  }

  function isShown(element) {
    for (const node of upward(element)) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
        return false;
      if (style.clipPath === 'inset(50%)') return false;
      // Text for screen readers only: a box of one pixel out of the flow.
      if (style.position === 'absolute' && node.offsetWidth <= 1 && node.offsetHeight <= 1)
        return false;
    }
    return true;
  }

  /** The color under the letters, or null over a picture, a gradient or a see-through element. */
  function colorBehind(element) {
    const layers = [];
    let opaque = false;
    for (const node of upward(element)) {
      const style = getComputedStyle(node);
      if (style.opacity !== '1') return null;
      if (opaque) continue;
      if (style.backgroundImage !== 'none') return null;
      layers.unshift(style.backgroundColor);
      opaque = paint([style.backgroundColor]).alpha > 0.995;
    }
    return paint(['#ffffff', ...layers]).hex;
  }

  /** A border as it is seen: a transparent side counts as none. */
  function borderOf(style, side) {
    const color = colorOf(style[`border${side}Color`]);
    const width = color === 'none' ? 0 : Number.parseFloat(style[`border${side}Width`]);
    return { width, color: width > 0 ? color : 'none' };
  }

  /** The fill, border and shape of the element itself, or null when it draws none. */
  function ownBox(element) {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const fill = colorOf(style.backgroundColor);
    const top = borderOf(style, 'Top');
    const bordered = top.width > 0 && borderOf(style, 'Left').width > 0;
    const { width, color: borderColor } = bordered ? top : { width: 0, color: 'none' };
    // A border in the color it lies on is not seen: its own fill, or without one what is behind.
    const under = () => (fill === 'none' ? colorBehind(element) : fill);
    const seen = borderColor !== 'none' && borderColor !== under();
    if (fill === 'none' && !seen) return null;
    const corner = Number.parseFloat(style.borderTopLeftRadius) || 0;
    const radius = style.borderTopLeftRadius.endsWith('%') ? (corner / 100) * rect.height : corner;
    return {
      fill,
      radius: Math.min(999, Math.round(radius)),
      height: Math.round(rect.height),
      width: Math.round(rect.width),
      border: seen ? width : 0,
      borderColor: seen ? borderColor : 'none',
    };
  }
  const spansPage = (element) => element.getBoundingClientRect().width >= innerWidth * 0.98;
  const noBox = { fill: 'none', radius: 0, height: 0, width: 0, border: 0, borderColor: 'none' };

  /** The closest filled or bordered box around the element that is not the page itself. */
  function boxOf(element) {
    let depth = 0;
    for (const node of upward(element)) {
      if (node === document.body || depth === BOX_DEPTH) break;
      depth += 1;
      const box = spansPage(node) ? null : ownBox(node);
      if (box) return box;
    }
    return noBox;
  }

  function lettersOf(element, color) {
    const style = getComputedStyle(element);
    return {
      size: Number(Number.parseFloat(style.fontSize).toFixed(1)),
      weight: Number(style.fontWeight),
      color: colorOf(color ?? style.color),
      behind: colorBehind(element),
      box: boxOf(element),
    };
  }

  function texts() {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = oneLine(node.textContent);
      const element = node.parentElement;
      if (!text || element.closest('script, style, noscript, option, title')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || !isShown(element)) continue;
      found.push({ kind: 'text', text, ...place(rect), ...lettersOf(element) });
    }
    return found;
  }

  // The place of the letters inside a field and not of the field, so that a mockup that draws the field as text has the same.
  function placeInField(element) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const inset = (side) =>
      Number.parseFloat(style[`border${side}Width`]) + Number.parseFloat(style[`padding${side}`]);
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const { fontBoundingBoxAscent, fontBoundingBoxDescent } = canvas.measureText('가');
    const letters = fontBoundingBoxAscent + fontBoundingBoxDescent;
    const line = Number.parseFloat(style.lineHeight) || letters;
    const above =
      element.tagName === 'TEXTAREA'
        ? inset('Top') + (line - letters) / 2
        : (rect.height - letters) / 2;
    const { x, y, width, height } = place(rect);
    return { x: x + Math.round(inset('Left')), y: y + Math.round(above), width, height };
  }

  function textInField(element) {
    if (element.tagName === 'SELECT') return oneLine(element.selectedOptions[0]?.textContent);
    return element.type === 'password' ? '' : oneLine(element.value);
  }

  function fields() {
    return [...document.querySelectorAll('input, textarea, select')]
      .filter((element) => !/^(?:checkbox|radio|hidden)$/u.test(element.type) && isShown(element))
      .map((element) => {
        const hint = element.placeholder && !element.value;
        return {
          kind: 'input',
          text: textInField(element) || element.placeholder || '[칸]',
          ...placeInField(element),
          ...lettersOf(element, hint ? getComputedStyle(element, '::placeholder').color : null),
        };
      })
      .filter(({ width }) => width >= 24);
  }

  function pictures() {
    return [...document.querySelectorAll('svg, img')]
      .filter((element) => element.getBoundingClientRect().width >= 6 && isShown(element))
      .map((element) => {
        const around = oneLine(element.closest('button, a, label, li')?.textContent);
        const label = (around || element.getAttribute('alt') || '').slice(0, 20);
        const common = { text: label, ...place(element.getBoundingClientRect()) };
        if (element.tagName === 'IMG')
          return { kind: 'image', ...common, color: 'none', strokeWidth: 0 };
        const shape = element.querySelector('path, circle, rect, line, polyline') ?? element;
        const { stroke, fill, strokeWidth } = getComputedStyle(shape);
        const drawn = stroke !== 'none';
        return {
          kind: 'icon',
          ...common,
          color: colorOf(drawn ? stroke : fill),
          strokeWidth: drawn ? Number.parseFloat(strokeWidth) : 0,
        };
      });
  }

  // Dividers and underlines: a border of an element that ownBox does not take for a box, or a flat element. The length is
  // in `width` and the thickness in `height`, also for a line that runs down (`column`).
  function lines() {
    const found = [];
    const add = (kind, x, y, width, height, color, behind) => {
      if (width < MIN_LINE_LENGTH || height <= 0 || color === 'none' || color === behind) return;
      const at = { x: Math.round(x), y: Math.round(y + scrollY), width: Math.round(width), height };
      found.push({ kind, text: '', ...at, color, strokeWidth: 0 });
    };
    for (const element of document.querySelectorAll('body *')) {
      if (element.closest('svg') || !isShown(element)) continue;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const [topSide, rightSide, bottomSide, leftSide] = ['Top', 'Right', 'Bottom', 'Left'].map(
        (side) => borderOf(style, side),
      );
      if (topSide.width > 0 && leftSide.width > 0) continue;
      const sides = [
        ['line', left, top, width, topSide],
        ['line', left, bottom, width, bottomSide],
        ['column', left, top, height, leftSide],
        ['column', right, top, height, rightSide],
      ].filter(([, , , , side]) => side.width > 0);
      // A line in the color it lies on is not seen.
      for (const [kind, x, y, length, side] of sides)
        add(kind, x, y, length, side.width, side.color, colorBehind(element));
      if (sides.length > 0) continue;
      const fill = colorOf(style.backgroundColor);
      if (fill === 'none') continue;
      const behind = colorBehind(element.parentElement);
      if (height <= MAX_LINE_THICKNESS)
        add('line', left, top, width, Math.round(height), fill, behind);
      else if (width <= MAX_LINE_THICKNESS)
        add('column', left, top, height, Math.round(width), fill, behind);
    }
    return found;
  }

  // Small shapes without letters: a check box, a radio button, a dot, the round ground of an icon. The browser's own check
  // boxes have no computed fill, so they count by their size alone.
  function marks() {
    const isSmall = (length) => length >= MARK_SIZE.min && length <= MARK_SIZE.max;
    const found = [];
    for (const element of document.querySelectorAll('body *')) {
      const rect = element.getBoundingClientRect();
      if (!isSmall(rect.width) || !isSmall(rect.height)) continue;
      if (element.closest('svg, img') || oneLine(element.textContent) || !isShown(element))
        continue;
      const native = element.matches('input[type="checkbox"], input[type="radio"]');
      const box =
        ownBox(element) ??
        (native
          ? { ...noBox, height: Math.round(rect.height), width: Math.round(rect.width) }
          : null);
      if (!box) continue;
      const label = oneLine(element.closest('button, a, label, li')?.textContent).slice(0, 20);
      found.push({
        kind: 'mark',
        text: label,
        ...place(rect),
        color: box.fill,
        strokeWidth: 0,
        box,
      });
    }
    return found;
  }

  // What a finger has to hit. A link inside a sentence is as high as its line and is left out (WCAG 2.5.8), and the label
  // around a check box is its place to press.
  function targets() {
    const inSentence = (element) =>
      element.matches('a') &&
      getComputedStyle(element).display === 'inline' &&
      [...element.parentElement.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && oneLine(node.textContent),
      );
    const choice = 'input[type="checkbox"], input[type="radio"]';
    return [...document.querySelectorAll('button, a, [role="button"], input, select, textarea')]
      .filter((element) => element.type !== 'hidden' && !inSentence(element))
      .map((element) => (element.matches(choice) && element.closest('label')) || element)
      .filter(isShown)
      .map((element) => ({
        kind: 'target',
        text: oneLine(element.textContent || element.getAttribute('aria-label')) || '[글 없음]',
        ...place(element.getBoundingClientRect()),
      }));
  }

  // The ground of the page: the last filled element that spans the width and most of the first screen.
  function ground() {
    const grounds = [document.documentElement, ...document.querySelectorAll('body, body *')].filter(
      (element) => {
        const style = getComputedStyle(element);
        const filled =
          colorOf(style.backgroundColor) !== 'none' || style.backgroundImage !== 'none';
        if (!filled || !isShown(element)) return false;
        const { height } = element.getBoundingClientRect();
        // The fill of the root elements covers the page whatever their own height is.
        const root = element === document.body || element === document.documentElement;
        return root || (spansPage(element) && height >= innerHeight * 0.6);
      },
    );
    const last = grounds.at(-1);
    const color = last ? (colorBehind(last) ?? 'none') : '#ffffff';
    return {
      kind: 'ground',
      text: '',
      x: 0,
      y: 0,
      width: innerWidth,
      height: 0,
      color,
      strokeWidth: 0,
    };
  }

  return [...texts(), ...fields(), ...pictures(), ...lines(), ...marks(), ...targets(), ground()];
}
