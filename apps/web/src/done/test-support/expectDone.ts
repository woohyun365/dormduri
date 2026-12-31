import { waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import { lastDone } from '../doneNotice';

/** What the notice over the page says is done, and what a screen reader hears after it. The page's own test does not draw it. */
export const expectDone = (words: string, next?: string) =>
  waitFor(() =>
    expect(lastDone()).toMatchObject({ words, spoken: next ? `${words}. ${next}` : words }),
  );
