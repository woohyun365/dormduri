import { encode } from 'uqr';

/** The empty edge a reader needs around the code, in modules. */
const QUIET_EDGE = 4;
/** About 1,200 pixels wide, enough for a poster. */
const PIXELS_PER_MODULE = 32;

export type QrCode = { readonly size: number; readonly dark: readonly (readonly boolean[])[] };

/** The QR code of an address with its empty edge. It still reads with a seventh of it covered. */
export function qrCode(address: string): QrCode {
  const { size, data } = encode(address, { ecc: 'M', border: QUIET_EDGE });
  return { size, dark: data };
}

/** The dark modules as one SVG path in units of a module. */
export function qrPath({ dark }: QrCode): string {
  return dark
    .flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join('');
}

/** Saves the code as a PNG file. False when the browser could not draw it. */
export async function saveQrImage(code: QrCode, name: string): Promise<boolean> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = code.size * PIXELS_PER_MODULE;
  const context = canvas.getContext('2d');
  if (!context) return false;
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = 'black';
  code.dark.forEach((row, y) =>
    row.forEach((isDark, x) => {
      if (!isDark) return;
      context.fillRect(
        x * PIXELS_PER_MODULE,
        y * PIXELS_PER_MODULE,
        PIXELS_PER_MODULE,
        PIXELS_PER_MODULE,
      );
    }),
  );
  const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!image) return false;
  const url = URL.createObjectURL(image);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${name}.png`;
  anchor.click();
  URL.revokeObjectURL(url);
  return true;
}
