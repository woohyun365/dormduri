/**
 * How much of the window's top the service's bar covers while the page scrolls: what lies there is not on the screen. The
 * room of `service-bar` (styles/tokens/utilities.css), and 0 on a page without the bar and on a low screen, as of a phone
 * that is turned, where the bar does not stay.
 */
export const barRoom = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
