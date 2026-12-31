// Writes src/styles/brandMark.generated.css: the logo's mark as utilities, the color cut inside the sheet. Run it after the
// mark in src/screens/ui/brand/art changes: `node scripts/build-brand-mark.mjs` in apps/web. sharp is the one next brings for
// its image server. src/styles/brandMark.test.ts holds what the sheet has against the original.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('next/package.json'))('sharp');

/** The largest the logo is drawn: 40px on a screen of three pixels a point. The 28px one takes the same picture. */
const PIXELS = 120;
const web = join(import.meta.dirname, '..');
const color = await sharp(join(web, 'src/screens/ui/brand/art/logo-mark.png'))
  .resize(PIXELS, PIXELS)
  .webp({ quality: 80, effort: 6 })
  .toBuffer();

writeFileSync(
  join(web, 'src/styles/brandMark.generated.css'),
  `/* Written by scripts/build-brand-mark.mjs from src/screens/ui/brand/art. Do not edit. */
@utility brand-mark {
  background: url('data:image/webp;base64,${color.toString('base64')}')
    center / contain no-repeat;
  print-color-adjust: exact;
}

@utility brand-mark-on-dark {
  background: url('../screens/ui/brand/art/logo-mark-white.png') center / contain no-repeat;
  print-color-adjust: exact;
}
`,
);
console.log(`brand-mark: ${color.length} bytes of webp, ${PIXELS}px`);
