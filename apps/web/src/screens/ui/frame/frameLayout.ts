// The page and card of the one-column frames (auth frame A, account frame K, which takes the card's look and sets its
// own spacing for a laptop's short screen; the split frame H draws the same card below lg). Height decides with width (the height branch of a phone on its side): the card needs the width of md and a screen at least 600px tall. A phone on its side
// (844×390) keeps an upright phone's bare column, as the card's margins took most of its 390px. Height has
// no breakpoint token, so the branch is an at-rule variant (src/screens/README.md, lint limits).

/** The page's margin above and below the column: the section margin where the card is drawn. */
export const cardPageMargin = 'py-8 md:[@media(min-height:37.5rem)]:py-section';

/** A flex column page centers the card on the screen where it is drawn. */
export const cardPageCenter = 'md:[@media(min-height:37.5rem)]:justify-center';

/** The card's look from md on a screen at least 600px tall, without its inside spacing (frame K sets its own). */
export const cardShapeFromMd =
  'md:[@media(min-height:37.5rem)]:rounded-sheet md:[@media(min-height:37.5rem)]:border md:[@media(min-height:37.5rem)]:border-stroke-subtle md:[@media(min-height:37.5rem)]:bg-layer-default md:[@media(min-height:37.5rem)]:depth-card';

/** The card around the column from md on a screen at least 600px tall. */
export const cardFromMd = `${cardShapeFromMd} md:[@media(min-height:37.5rem)]:p-10`;
