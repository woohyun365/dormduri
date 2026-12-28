import closingDawnTall from './art/closing-dawn-tall.webp';
import closingDawnWide from './art/closing-dawn-wide.webp';
import heroNightTall from './art/hero-night-tall.webp';
import heroNightWide from './art/hero-night-wide.webp';

// The landing's pictures, new assets the Owner allowed for this page: made by the Owner with
// ChatGPT image generation (GPT-6 High) on 2026-10-23 and 24, an original bear with no school mascot,
// name or colors. The files here are smaller copies of the Owner's originals.

// 1672×941 landscape and 941×1672 portrait cuts of one scene; the bears sit at the lower edges.
export const heroNight = { wide: heroNightWide, tall: heroNightTall };

// The wide cut fills every screen 3:5 and wider; upright phones get the tall cut, bottom-aligned so the
// bears stay low. Wider than a phone, the tall cut grows to the full width and puts the desk lamps and
// the moon right behind the copy, so tablets take the middle of the wide cut. The aspect-ratio
// condition is not a breakpoint token (screens/README.md, lint 한계).
export const wideNightMedia = '(min-aspect-ratio: 3/5)';

// The same room at dawn on move-in day, 1916×821 and 1122×1402, center left calm and dark.
export const closingDawn = { wide: closingDawnWide, tall: closingDawnTall };
