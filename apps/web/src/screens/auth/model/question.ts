/** A question's words, broken into two lines where they read best. */
export type QuestionTitle = string | readonly [first: string, second: string];

/** The words as a screen reader hears them, in one line. */
export function questionName(title: QuestionTitle): string {
  return typeof title === 'string' ? title : title.join(' ');
}

/**
 * The side a question comes in from: on from the one before it, or back from a later one. Null for the one a page opens
 * on, which stands still and takes no focus.
 */
export type QuestionSide = 'next' | 'back' | null;
