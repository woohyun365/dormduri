import { describe, expect, it } from 'vitest';
import { inShownOrder, type FaqRow } from './faq-records.js';
import { nextUpdatedAt } from './faq.service.js';

type Place = FaqRow['placements'][number];

const center = (sortOrder: number): Place => ({ surface: 'SUPPORT_CENTER', sortOrder });
const landing = (sortOrder: number): Place => ({ surface: 'LANDING', sortOrder });
const article = (id: string, ...placements: Place[]) => ({ id, placements });
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

describe('inShownOrder', () => {
  it('puts the support center first, then the landing page only, then the articles placed nowhere', () => {
    const rows = [
      article('nowhere'),
      article('landing-only', landing(1)),
      article('second', landing(1), center(20)),
      article('first', center(10)),
    ];
    expect(ids(inShownOrder(rows))).toEqual(['first', 'second', 'landing-only', 'nowhere']);
  });

  it('follows the surface asked for, and the id where two orders are the same', () => {
    const rows = [
      article('b', center(1), landing(30)),
      article('c', center(2), landing(10)),
      article('a', center(3), landing(30)),
    ];
    expect(ids(inShownOrder(rows, 'LANDING'))).toEqual(['c', 'a', 'b']);
  });
});

describe('nextUpdatedAt', () => {
  it('moves past the time the operator read even when the clock has not', () => {
    const read = new Date('2026-12-23T01:00:00.005Z');
    expect(nextUpdatedAt(read, read).toISOString()).toBe('2026-12-23T01:00:00.006Z');
    expect(nextUpdatedAt(read, new Date('2026-12-23T00:59:59.000Z'))).toEqual(
      new Date('2026-12-23T01:00:00.006Z'),
    );
    expect(nextUpdatedAt(read, new Date('2026-12-23T01:00:09.000Z'))).toEqual(
      new Date('2026-12-23T01:00:09.000Z'),
    );
  });
});
