import { describe, expect, it } from 'vitest';
import {
  backofficeNoticeDraftCreateRequestSchema,
  backofficeNoticePublishedUpdateRequestSchema,
} from '@repo/shared/backoffice';
import {
  contentBody,
  copiedNoticeForm,
  draftProblems,
  EMPTY_NOTICE_FORM,
  fromKstInput,
  maintenanceOver,
  noticeForm,
  publicationProblems,
  publishedProblems,
  toKstInput,
  withMaintenanceEnd,
  type NoticeForm,
} from './notice-form';
import { noticeMaintenanceDraft, noticeWithdrawn } from '../../ui/__stories__/notice-fixtures';

const NOW = '2026-12-01T01:00:00.000Z';

const written: NoticeForm = {
  ...EMPTY_NOTICE_FORM,
  title: ' 제목 ',
  summary: '요약',
  body: '첫 줄\n둘째 줄',
};

describe('Korean times', () => {
  it('shows an instant as Korean time and reads it back, across a day and a year', () => {
    expect(toKstInput('2026-12-31T15:30:00.000Z')).toBe('2027-01-01T00:30');
    expect(fromKstInput('2027-01-01T00:30')).toBe('2026-12-31T15:30:00.000Z');
    expect(toKstInput(null)).toBe('');
    expect(fromKstInput('')).toBeNull();
  });
});

describe('what a save sends', () => {
  it('sends trimmed text and drops the maintenance times outside a maintenance notice', () => {
    const form = {
      ...written,
      maintenanceStartsAt: '2026-12-05T02:00',
      maintenanceEndsAt: '2026-12-05T05:00',
    };
    const body = contentBody(form);
    expect(body).toMatchObject({
      title: '제목',
      body: '첫 줄\n둘째 줄',
      maintenanceStartsAt: null,
      maintenanceEndsAt: null,
    });
    expect(
      backofficeNoticeDraftCreateRequestSchema.safeParse({ ...body, publishedAt: null }).success,
    ).toBe(true);
    expect(
      backofficeNoticePublishedUpdateRequestSchema.safeParse({
        ...contentBody({ ...form, severity: 'MAINTENANCE' }),
        revision: 1,
      }).success,
    ).toBe(true);
  });

  it('copies the text and the importance of an earlier notice and no time', () => {
    expect(copiedNoticeForm(noticeWithdrawn)).toEqual({
      ...EMPTY_NOTICE_FORM,
      title: noticeWithdrawn.title,
      summary: noticeWithdrawn.summary,
      body: noticeWithdrawn.body,
      severity: 'CRITICAL',
    });
  });
});

describe('the end of a maintenance notice', () => {
  it('follows the maintenance end until the operator sets another', () => {
    const first = withMaintenanceEnd(EMPTY_NOTICE_FORM, '2026-12-05T05:00');
    expect(first.endsAt).toBe('2026-12-05T05:00');
    const moved = withMaintenanceEnd(first, '2026-12-05T06:00');
    expect(moved.endsAt).toBe('2026-12-05T06:00');
    const own = withMaintenanceEnd({ ...moved, endsAt: '2026-12-05T09:00' }, '2026-12-05T07:00');
    expect(own).toMatchObject({
      maintenanceEndsAt: '2026-12-05T07:00',
      endsAt: '2026-12-05T09:00',
    });
  });
});

describe('problems named before a call', () => {
  it('names every empty text and both missing maintenance times', () => {
    expect(draftProblems({ ...EMPTY_NOTICE_FORM, title: '  ', severity: 'MAINTENANCE' })).toEqual([
      '제목을 입력하세요.',
      '요약을 입력하세요.',
      '본문을 입력하세요.',
      '점검 시작과 점검 끝을 모두 정하세요.',
    ]);
  });

  it('asks to shorten the title an older notice kept, on a draft and on a published notice', () => {
    const titled = (length: number) => ({ ...written, title: ' ' + '가'.repeat(length) + ' ' });
    expect(draftProblems(titled(50))).toEqual([]);
    expect(draftProblems(titled(51))).toEqual(['제목을 50자 이내로 줄이세요.']);
    expect(publishedProblems(titled(51), NOW, NOW)).toEqual(['제목을 50자 이내로 줄이세요.']);
  });

  it('refuses a maintenance that ends when it starts', () => {
    const form = {
      ...written,
      severity: 'MAINTENANCE' as const,
      maintenanceStartsAt: '2026-12-05T05:00',
      maintenanceEndsAt: '2026-12-05T05:00',
    };
    expect(draftProblems(form)).toEqual(['점검 끝을 점검 시작보다 뒤로 고치세요.']);
  });

  it('lets a draft keep times that passed but not an end at its start', () => {
    const passed = { ...written, startsAt: '2026-11-01T09:00', endsAt: '2026-11-02T09:00' };
    expect(draftProblems(passed)).toEqual([]);
    expect(draftProblems({ ...passed, endsAt: passed.startsAt })).toEqual([
      '게시 끝을 게시 시작보다 뒤로 고치거나 비우세요.',
    ]);
  });

  it('refuses for a published notice an end that passed or that comes before a start ahead', () => {
    const endsAt = (value: string) => ({ ...written, endsAt: value });
    // 10:00 in Korea is NOW.
    expect(publishedProblems(endsAt('2026-12-01T10:00'), NOW, NOW)).toEqual([
      '게시 끝이 이미 지났습니다. 뒤 시각으로 고치거나 비우세요.',
    ]);
    expect(publishedProblems(endsAt('2026-12-01T10:01'), NOW, NOW)).toEqual([]);
    expect(publishedProblems(endsAt('2026-12-01T12:00'), '2026-12-01T03:00:00.000Z', NOW)).toEqual([
      '게시 끝을 게시 시작보다 뒤로 고치거나 비우세요.',
    ]);
    expect(publishedProblems(endsAt(''), NOW, NOW)).toEqual([]);
  });

  it('says why a saved draft cannot be published', () => {
    const times = (publishedAt: string | null, expiresAt: string | null) =>
      publicationProblems({ publishedAt, expiresAt }, NOW);
    expect(times(null, null)).toEqual([]);
    expect(times('2026-12-01T01:00:00.001Z', null)).toEqual([]);
    expect(times(NOW, null)).toEqual([expect.stringContaining('예정한 게시 시작이 지났습니다.')]);
    expect(times(null, NOW)).toEqual([expect.stringContaining('게시 끝이 이미 지났습니다.')]);
    expect(times(null, '2026-12-01T01:00:00.001Z')).toEqual([]);
  });

  it('tells a maintenance that is over when the notice starts', () => {
    expect(maintenanceOver(noticeMaintenanceDraft, NOW)).toBe(false);
    expect(
      maintenanceOver({ publishedAt: null, maintenanceEndsAt: '2026-12-01T00:00:00.000Z' }, NOW),
    ).toBe(true);
    expect(maintenanceOver({ publishedAt: null, maintenanceEndsAt: null }, NOW)).toBe(false);
  });

  it('reads a notice into the form in Korean time', () => {
    expect(noticeForm(noticeMaintenanceDraft)).toMatchObject({
      startsAt: '2026-12-03T09:00',
      endsAt: '2026-12-05T05:00',
      maintenanceStartsAt: '2026-12-05T02:00',
      maintenanceEndsAt: '2026-12-05T05:00',
    });
  });
});
