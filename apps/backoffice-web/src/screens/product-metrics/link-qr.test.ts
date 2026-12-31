import type { PromotionLink } from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';
import { readQr } from '@/test/read-qr';
import { qrCode } from './link-qr';
import { linkAddress, linkTags } from './promotion-link-address';

const read = (address: string) => {
  const { dark, size } = qrCode(address);
  return readQr((x, y) => dark[y + 4]![x + 4]!, size - 8);
};

describe('the QR code of a promotion link', () => {
  it.each<[PromotionLink['channel'], PromotionLink['page'], string]>([
    ['AD', 'LANDING', 'a'],
    ['PRINT', 'LANDING', 'dorm'],
    ['PRINT', 'SIGNUP', 'dorm-2027'],
    ['COMMUNITY', 'SIGNUP', 'a'.repeat(40)],
  ])('reads as the address of the link: %s %s %s', (channel, page, campaign) => {
    const address = linkAddress({ page, tags: linkTags(channel, campaign) });
    expect(read(address)).toBe(address);
  });

  it('keeps four empty modules on every side', () => {
    const { dark, size } = qrCode('https://dormduri.com/');
    expect(dark).toHaveLength(size);
    const edge = (at: number) => at < 4 || at >= size - 4;
    expect(dark.every((row, y) => row.every((on, x) => !on || (!edge(x) && !edge(y))))).toBe(true);
  });
});
