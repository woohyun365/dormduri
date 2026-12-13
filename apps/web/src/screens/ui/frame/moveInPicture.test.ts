import { describe, expect, it, vi } from 'vitest';
import { moveInPicture } from './moveInPicture';

// Static image imports are file paths in tests; the picture's size is the Owner's file (941×1672).
vi.mock('./art/move-in-dawn-tall.webp', () => ({
  default: { src: '/move-in-dawn-tall.webp', width: 941, height: 1672 },
}));

describe('moveInPicture', () => {
  it('is fetched at once and first, as the largest paint of the first screen', () => {
    const picture = moveInPicture();

    expect(picture.loading).toBe('eager');
    expect(picture.fetchPriority).toBe('high');
    expect(picture.alt).toBe('');
    expect(picture.srcSet).toContain('move-in-dawn-tall.webp');
  });
});
