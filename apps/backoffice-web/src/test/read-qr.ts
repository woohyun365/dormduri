/**
 * Reads the text of a QR code from its dark modules, as a phone does after it has found the grid: the format bits, the mask,
 * the zigzag, the blocks and the bytes. Written from the standard (ISO/IEC 18004) apart from the encoder, so a test can say
 * what a printed code opens. It reads versions 1 to 10 at level M without damage and corrects no error.
 */

/** Data code words of each block at level M, by version. */
const DATA_BLOCKS: readonly (readonly number[])[] = [
  [16],
  [28],
  [44],
  [32, 32],
  [43, 43],
  [27, 27, 27, 27],
  [31, 31, 31, 31],
  [38, 38, 39, 39],
  [36, 36, 36, 37, 37],
  [43, 43, 43, 43, 44],
];
const ALIGNMENT: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];
const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
const FORMAT_XOR = 0b101010000010010;
const LEVEL_M = 0b00;
const BYTE_MODE = 0b0100;

/** `isDark(x, y)` of the code without its empty edge, and its side in modules. */
export function readQr(isDark: (x: number, y: number) => boolean, side: number): string {
  const version = (side - 17) / 4;
  const dataBlocks = DATA_BLOCKS[version - 1];
  if (!dataBlocks) throw new Error(`not a side this reader knows: ${side}`);

  // The fifteen format bits around the top left finder, the highest first.
  const format =
    [
      [0, 8],
      [1, 8],
      [2, 8],
      [3, 8],
      [4, 8],
      [5, 8],
      [7, 8],
      [8, 8],
      [8, 7],
      [8, 5],
      [8, 4],
      [8, 3],
      [8, 2],
      [8, 1],
      [8, 0],
    ].reduce((bits, [x, y]) => (bits << 1) | Number(isDark(x!, y!)), 0) ^ FORMAT_XOR;
  if (format >> 13 !== LEVEL_M) throw new Error('not level M');
  const mask = MASKS[(format >> 10) & 0b111]!;

  const centers = ALIGNMENT[version - 1]!;
  const inFinder = (x: number, y: number) =>
    (x < 9 && y < 9) || (x >= side - 8 && y < 9) || (x < 9 && y >= side - 8);
  const isFunction = (x: number, y: number) =>
    inFinder(x, y) ||
    x === 6 ||
    y === 6 ||
    centers.some((cy) =>
      centers.some((cx) => !inFinder(cx, cy) && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2),
    ) ||
    (version >= 7 && ((x >= side - 11 && y < 6) || (y >= side - 11 && x < 6)));

  const bits: number[] = [];
  let upward = true;
  for (let right = side - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < side; step += 1) {
      const y = upward ? side - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (!isFunction(x, y)) bits.push(Number(isDark(x, y) !== mask(x, y)));
      }
    }
    upward = !upward;
  }
  const word = (at: number) => Number.parseInt(bits.slice(at * 8, at * 8 + 8).join(''), 2);

  // The code words of the blocks take turns; a longer block goes on alone.
  const blocks: number[][] = dataBlocks.map(() => []);
  let next = 0;
  for (let index = 0; index < Math.max(...dataBlocks); index += 1) {
    dataBlocks.forEach((length, block) => {
      if (index < length) blocks[block]!.push(word(next++));
    });
  }
  const data = blocks.flat().flatMap((byte) => [...byte.toString(2).padStart(8, '0')].map(Number));
  const take = (from: number, length: number) =>
    Number.parseInt(data.slice(from, from + length).join(''), 2);
  if (take(0, 4) !== BYTE_MODE) throw new Error('not byte mode');
  const lengthBits = version < 10 ? 8 : 16;
  const length = take(4, lengthBits);
  return new TextDecoder().decode(
    Uint8Array.from({ length }, (_, index) => take(4 + lengthBits + index * 8, 8)),
  );
}
