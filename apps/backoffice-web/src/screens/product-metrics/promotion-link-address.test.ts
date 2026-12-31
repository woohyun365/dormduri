import { createPromotionLinkRequestSchema } from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_PATTERN,
  LINK_CHANNELS,
  linkAddress,
  linkTags,
  tagsText,
} from './promotion-link-address';

const tags = linkTags('PRINT', 'dorm');

describe('the address of a promotion link', () => {
  it('opens the screen it was made for, with its three tags', () => {
    expect(linkAddress({ page: 'LANDING', tags })).toBe(
      'https://dormduri.com/?utm_source=poster&utm_medium=print&utm_campaign=dorm',
    );
    expect(linkAddress({ page: 'SIGNUP', tags })).toBe(
      'https://dormduri.com/signup?utm_source=poster&utm_medium=print&utm_campaign=dorm',
    );
    expect(tagsText(tags)).toBe('utm_source=poster · utm_medium=print · utm_campaign=dorm');
  });

  it('gives every channel tags of its own that the API takes', () => {
    const made = LINK_CHANNELS.map((channel) => linkTags(channel, 'march'));
    for (const [index, channel] of LINK_CHANNELS.entries()) {
      const request = { name: '3월', channel, page: 'LANDING', tags: made[index] };
      expect(createPromotionLinkRequestSchema.safeParse(request).success).toBe(true);
    }
    expect(new Set(made.map(tagsText)).size).toBe(LINK_CHANNELS.length);
  });

  it.each([
    ['dorm-2027', true],
    ['a'.repeat(40), true],
    ['a'.repeat(41), false],
    ['Dorm', false],
    ['-dorm', false],
    ['기숙사', false],
    ['dorm_1', false],
  ])('takes %s as the name of a link: %s', (campaign, taken) => {
    // How a browser reads `pattern`.
    expect(new RegExp(`^(?:${CAMPAIGN_PATTERN})$`, 'v').test(campaign)).toBe(taken);
  });
});
