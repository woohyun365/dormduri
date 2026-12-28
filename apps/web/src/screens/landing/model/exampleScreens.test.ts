import { buildPublicProfileCompatibility } from '@repo/profile-util';
import { describe, expect, it } from 'vitest';
import { exampleViewer } from './demoData';
import {
  exampleCandidates,
  exampleComparison,
  examplePartner,
  exampleScreenCopy,
  exampleScreens,
} from './exampleScreens';

// The drawn screens are examples of a real comparison: what they show follows the service's scoring.
describe('the example screens', () => {
  it('lists the candidates best fit first, with bars that differ and never a full one', () => {
    const fits = exampleCandidates.map((person) => person.fit);
    expect(fits).toEqual([...fits].sort((a, b) => b - a));
    expect(new Set(fits).size).toBe(fits.length);
    expect(fits[0]).toBeLessThan(100);
  });

  it('opens the best candidate, with an item that fits and one to ask about', () => {
    expect(examplePartner.name).toBe(exampleCandidates[0]?.name);
    expect(exampleComparison).toHaveLength(6);
    const fits = exampleComparison.map((row) => row.fits);
    expect(fits).toContain(true);
    expect(fits).toContain(false);
  });

  it('gives the visitor the answers the comparison shows', () => {
    const own = buildPublicProfileCompatibility(exampleViewer, exampleViewer).axes;
    for (const row of exampleComparison) {
      expect(row.mine).toBe(own.find((axis) => axis.id === row.id)?.comparison.viewerText);
    }
  });

  it('writes no score out: a number belongs to an answer or a clock only', () => {
    const words = JSON.stringify([
      exampleScreenCopy,
      Object.values(exampleScreens).map((screen) => screen.label),
    ]);
    expect(words).not.toMatch(/\d\s*(점|%|명|퍼센트)/);
  });
});
