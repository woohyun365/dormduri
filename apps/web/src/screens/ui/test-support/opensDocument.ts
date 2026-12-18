import { fireEvent } from '@testing-library/react';

/**
 * Clicks a link and says whether the browser would follow it with a document load: next/link prevents the click's
 * default and moves inside the page instead. The load itself is stopped, as jsdom has none.
 */
export function opensDocument(link: HTMLElement): boolean {
  let followed = false;
  const look = (event: Event) => {
    followed = !event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', look);
  fireEvent.click(link);
  document.removeEventListener('click', look);
  return followed;
}
