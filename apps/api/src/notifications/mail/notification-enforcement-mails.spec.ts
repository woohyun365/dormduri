import type { Prisma } from '@repo/database/client';
import { describe, expect, it, vi } from 'vitest';
import { NotificationEnforcementMails } from './notification-enforcement-mails.js';

const client = {} as Prisma.TransactionClient;
const ref = { recipientUserId: 'member-1', enforcementNoticeId: 'sanction.sanction-1' };
const now = new Date('2026-12-23T01:00:00.000Z');

describe('NotificationEnforcementMails', () => {
  it('등록한 읽기 함수에 받는 회원과 고지 id와 시각을 넘기고 그 답을 돌려준다', async () => {
    const mails = new NotificationEnforcementMails();
    const reader = vi.fn().mockResolvedValue({ kind: 'PERMANENT_BAN' });
    mails.registerEnforcementMailMeasure(reader);

    await expect(mails.measure(client, ref, now)).resolves.toEqual({ kind: 'PERMANENT_BAN' });
    expect(reader).toHaveBeenCalledExactlyOnceWith(client, ref, now);
  });

  it('등록이 없거나 두 번이면 오류다', async () => {
    const mails = new NotificationEnforcementMails();
    await expect(mails.measure(client, ref, now)).rejects.toThrow('is registered');

    mails.registerEnforcementMailMeasure(vi.fn());
    expect(() => mails.registerEnforcementMailMeasure(vi.fn())).toThrow('already registered');
  });
});
