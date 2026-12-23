import { describe, expect, it } from 'vitest';
import {
  contentMeasureNoticeStatus,
  parseEnforcementNoticeId,
  sanctionNoticeStatus,
  toEnforcementNoticeId,
} from '../src/index.js';

const now = new Date('2027-03-10T00:00:00.000Z');
const later = new Date('2027-03-10T00:00:00.001Z');
const open = { endsAt: null, revokedAt: null };

describe('enforcement record', () => {
  it.each(['FEEDBACK', 'WARNING'] as const)('%s는 제한이 없어 끝난 조치로 읽힌다', (kind) => {
    expect(sanctionNoticeStatus({ kind, ...open }, now)).toBe('ENDED');
  });

  it.each(['CONTENT_RESTRICTION', 'SUSPENSION'] as const)(
    '%s는 끝 시각 전까지 진행 중이고 끝 시각이 되면 끝난다',
    (kind) => {
      expect(sanctionNoticeStatus({ kind, endsAt: later, revokedAt: null }, now)).toBe('ACTIVE');
      expect(sanctionNoticeStatus({ kind, endsAt: now, revokedAt: null }, now)).toBe('ENDED');
    },
  );

  it.each(['SUSPENSION', 'PERMANENT_BAN'] as const)(
    '끝 시각이 없는 %s는 철회 전까지 진행 중이다',
    (kind) => {
      expect(sanctionNoticeStatus({ kind, ...open }, now)).toBe('ACTIVE');
      expect(sanctionNoticeStatus({ kind, endsAt: null, revokedAt: now }, now)).toBe('ENDED');
    },
  );

  it('임시조치는 숨기고 있는 동안만 진행 중이다', () => {
    expect(contentMeasureNoticeStatus('HIDDEN')).toBe('ACTIVE');
    expect(contentMeasureNoticeStatus('DELETED')).toBe('ENDED');
    expect(contentMeasureNoticeStatus('RESTORED')).toBe('ENDED');
  });

  it('고지 id는 장부 종류와 행 id로 만들고 그대로 되읽는다', () => {
    for (const type of ['sanction', 'content-measure'] as const) {
      const id = toEnforcementNoticeId({ type, recordId: 'record-1' });
      expect(id).toBe(`${type}.record-1`);
      expect(parseEnforcementNoticeId(id)).toEqual({ type, recordId: 'record-1' });
    }
  });

  it.each([
    '',
    'record-1',
    'sanction.',
    'sanction. ',
    'sanction. record-1',
    '.record-1',
    'sanction:record-1',
    'season-participant:record-1',
  ])('장부 고지가 아닌 id %j는 읽지 않는다', (value) => {
    expect(parseEnforcementNoticeId(value)).toBeNull();
  });
});
