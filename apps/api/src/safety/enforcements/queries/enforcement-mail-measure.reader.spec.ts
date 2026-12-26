import { describe, expect, it, vi } from 'vitest';
import { readEnforcementMailMeasure } from './enforcement-mail-measure.reader.js';

const now = new Date('2026-12-23T01:00:00.000Z');
const later = new Date('2027-01-15T06:00:00.000Z');
const ref = { recipientUserId: 'member-1', enforcementNoticeId: 'sanction.s1' };

function clientWith(row: { kind: string; endsAt: Date | null; revokedAt: Date | null } | null) {
  const findFirst = vi.fn().mockResolvedValue(row);
  return { client: { sanction: { findFirst } } as never, findFirst };
}

describe('readEnforcementMailMeasure', () => {
  it.each([
    [
      '끝나는 시각이 있는 정지',
      { kind: 'SUSPENSION', endsAt: later },
      { kind: 'SUSPENSION', until: later },
    ],
    [
      '끝을 정하지 않은 정지',
      { kind: 'SUSPENSION', endsAt: null },
      { kind: 'SUSPENSION', until: null },
    ],
    ['영구정지', { kind: 'PERMANENT_BAN', endsAt: null }, { kind: 'PERMANENT_BAN' }],
  ])('받는 회원의 %s를 읽는다', async (_name, row, measure) => {
    const { client, findFirst } = clientWith({ ...row, revokedAt: null });

    await expect(readEnforcementMailMeasure(client, ref, now)).resolves.toEqual(measure);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 's1', targetUserId: 'member-1' } }),
    );
  });

  it.each([
    ['취소됐거나 바뀐 조치', { kind: 'SUSPENSION', endsAt: later, revokedAt: now }],
    ['끝난 정지', { kind: 'SUSPENSION', endsAt: now, revokedAt: null }],
    ['정지가 아닌 조치', { kind: 'CONTENT_RESTRICTION', endsAt: null, revokedAt: null }],
    ['없는 조치나 다른 회원의 조치', null],
  ])('%s에는 메일이 없다', async (_name, row) => {
    await expect(readEnforcementMailMeasure(clientWith(row).client, ref, now)).resolves.toBeNull();
  });

  it('글 가림의 고지 id로는 제재를 읽지 않는다', async () => {
    const { client, findFirst } = clientWith(null);

    await expect(
      readEnforcementMailMeasure(
        client,
        { ...ref, enforcementNoticeId: 'content-measure.m1' },
        now,
      ),
    ).resolves.toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
