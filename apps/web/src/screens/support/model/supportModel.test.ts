import { createSupportTicketRequestSchema } from '@repo/shared/support';
import { describe, expect, it } from 'vitest';
import { appealPath, reportAppealPath } from '@/screens/ui/model/servicePaths';
import {
  appealAbout,
  inquiryFormPath,
  isAppealWithoutRecord,
  readCategory,
  readInquiryAddress,
  type AddressQuery,
} from './inquiryAddress';
import {
  appealChoices,
  asRestricted,
  inquiryKinds,
  mapInquiryRefusal,
  missingInquiryFields,
  startInquiry,
  toCreateRequest,
} from './inquiryForm';
import { toInquiryDetail, toInquiryRows } from './supportAnswers';
import { appealDecisionCopy, inquiryFormCopy } from './supportCopy';
import { formatDay, formatDayAndTime, formatSince, formatWaitEnd } from './supportTime';

const queryOf = (path: string): AddressQuery =>
  Object.fromEntries(new URLSearchParams(path.split('?')[1]));
const none = { category: null, appeal: null, related: null, faq: null };

describe('the writing page address', () => {
  it('reads the links the service makes and writes the same address back', () => {
    for (const [path, about] of [
      [appealPath('e3', 'SANCTION'), 'measure'],
      [reportAppealPath('r3'), 'report'],
      [inquiryFormPath({ category: 'SEASON', faq: 'f1' }), null],
      [inquiryFormPath(), null],
    ] as const) {
      const address = readInquiryAddress(queryOf(path));
      expect(appealAbout(address)).toBe(about);
      expect(readInquiryAddress(queryOf(inquiryFormPath(address)))).toEqual(address);
    }
  });

  it('writes every value it reads as it is, so the login takes the address back', () => {
    const address = {
      category: 'APPEAL',
      appeal: 'SANCTION',
      related: 'a.b_c~1-2',
      faq: 'f~1',
    } as const;
    expect(inquiryFormPath(address)).toBe(
      '/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=a.b_c~1-2&faq=f~1',
    );
  });

  it('drops a value the service does not have, a repeated one and a record without an appeal', () => {
    expect(readInquiryAddress({ category: 'NOPE', faq: ['f1', 'f2'] })).toEqual(none);
    expect(readInquiryAddress({ category: 'BUG', related: 'r3', appeal: 'SANCTION' })).toEqual({
      ...none,
      category: 'BUG',
    });
    expect(readInquiryAddress({ category: 'APPEAL', appeal: 'NOPE', related: '../r3' })).toEqual({
      ...none,
      category: 'APPEAL',
    });
    expect(readCategory({ category: 'x'.repeat(200) })).toBeNull();
  });
});

describe('the inquiry form', () => {
  it.each([
    [reportAppealPath('r3'), 'REPORT_RESULT'],
    [appealPath('e3', 'SANCTION'), 'SANCTION'],
    [appealPath('e3', 'TEMPORARY_RESTRICTION'), 'TEMPORARY_RESTRICTION'],
  ])('fixes the kind of an appeal its record names (%s)', (path, kind) => {
    const address = readInquiryAddress(queryOf(path));
    expect(startInquiry(address)).toMatchObject({ category: 'APPEAL', appealCategory: kind });
    expect(appealChoices(address)).toEqual([kind]);
  });

  // An appeal starts from the record it is about (IE-R9), so one without a record has no form: the page sends it on.
  it('takes an appeal without a record to be one the form does not write', () => {
    expect(isAppealWithoutRecord({ ...none, category: 'APPEAL' })).toBe(true);
    expect(isAppealWithoutRecord({ ...none, category: 'APPEAL', appeal: 'SANCTION' })).toBe(true);
    expect(isAppealWithoutRecord(readInquiryAddress(queryOf(appealPath('e3', 'SANCTION'))))).toBe(
      false,
    );
    expect(isAppealWithoutRecord({ ...none, category: 'BUG' })).toBe(false);
  });

  it('offers every kind but an appeal, and a restricted member the privacy request alone', () => {
    expect(inquiryKinds(false)).toContain('SEASON');
    expect(inquiryKinds(false)).not.toContain('APPEAL');
    expect(inquiryKinds(true)).toEqual(['PRIVACY_REQUEST']);
    const about = readInquiryAddress(queryOf(appealPath('e3', 'SANCTION')));
    const opened = startInquiry({ ...none, category: 'BUG' });
    expect(asRestricted(opened, none).category).toBe('PRIVACY_REQUEST');
    expect(asRestricted(startInquiry(about), about)).toMatchObject({
      category: 'APPEAL',
      appealCategory: 'SANCTION',
    });
  });

  it("asks the kind of an appeal its address leaves out, without a report's result", () => {
    for (const address of [
      { appeal: null, related: 'e3' },
      { appeal: 'SANCTION', related: null },
      { appeal: null, related: null },
    ] as const) {
      expect(appealChoices(address)).toEqual([
        'SANCTION',
        'TEMPORARY_RESTRICTION',
        'CONTENT_ACTION',
      ]);
    }
    // An address that names a report's result without the report starts without a kind.
    expect(startInquiry({ ...none, category: 'APPEAL', appeal: 'REPORT_RESULT' })).toMatchObject({
      appealCategory: null,
    });
  });

  it('names the missing fields in the form order', () => {
    const blank = startInquiry(none);
    expect(missingInquiryFields(blank)).toEqual(['category', 'subject', 'body']);
    expect(
      missingInquiryFields({ ...blank, category: 'APPEAL', subject: ' ', body: '본문' }),
    ).toEqual(['appealCategory', 'subject']);
  });

  it('makes a request the service takes, with the parts of an appeal only for an appeal', () => {
    const values = {
      category: 'BUG',
      appealCategory: 'SANCTION',
      subject: ' 제목 ',
      body: ' 본문 ',
      emailReplyConsent: true,
    } as const;
    const plain = toCreateRequest(values, { ...none, related: 'e3', faq: 'f1' });
    expect(plain).toEqual({
      category: 'BUG',
      subject: '제목',
      body: '본문',
      emailReplyConsent: true,
      sourceFaqArticleId: 'f1',
    });
    const appeal = toCreateRequest(
      { ...values, category: 'APPEAL' },
      { ...none, category: 'APPEAL', related: 'e3' },
    );
    expect(appeal).toMatchObject({ appealCategory: 'SANCTION', relatedEntityId: 'e3' });
    for (const request of [plain, appeal]) {
      expect(createSupportTicketRequestSchema.safeParse(request).success).toBe(true);
    }
  });

  it('reads why an inquiry was refused', () => {
    const retryAt = '2026-12-21T12:09:30.000Z';
    expect(mapInquiryRefusal({ code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt })).toEqual({
      kind: 'limited',
      retryAt,
    });
    // A limit that names no time is a failed try, not a screen without a time.
    expect(mapInquiryRefusal({ code: 'SUPPORT_TICKET_RATE_LIMITED' })).toEqual({ kind: 'failed' });
    for (const code of [
      'SUPPORT_RELATED_REPORT_NOT_FOUND',
      'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND',
    ]) {
      expect(mapInquiryRefusal({ code })).toEqual({ kind: 'relatedMissing' });
    }
    expect(mapInquiryRefusal({ code: 'INTERNAL' })).toEqual({ kind: 'failed' });
  });
});

// The decision bears on the member's rights, so what tells it speaks formally (fe.ds.copy-style). A request to the
// member ('…해 주세요') is the same in both.
describe('what tells the decision on an appeal', () => {
  const sentences = [appealDecisionCopy, inquiryFormCopy.appealFinal]
    .flatMap((copy) => Object.values(copy))
    .flatMap((value) =>
      typeof value === 'object' && value !== null ? Object.values(value) : value,
    )
    .filter((value): value is string => typeof value === 'string')
    .flatMap((value) => value.split('. '));

  it.each(sentences)('speaks formally: %s', (sentence) => {
    expect(sentence).not.toMatch(/(?<!주세)요\.?$/);
  });
});

describe('the help center times', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');

  it('says the day in Korean time, with the year when it is not this year', () => {
    expect(formatDay('2026-12-20T15:30:00.000Z', now)).toBe('12월 21일');
    expect(formatDay('2025-12-20T14:00:00.000Z', now)).toBe('2025년 12월 20일');
    expect(formatDayAndTime('2026-12-21T06:10:00.000Z', now)).toBe('12월 21일 오후 3:10');
  });

  it('says how long ago within a day, and never a time before the wait ends', () => {
    const ago = (minutes: number) =>
      formatSince(new Date(now.getTime() - minutes * 60_000).toISOString(), now);
    expect([ago(0), ago(-1), ago(1), ago(59), ago(60), ago(23 * 60 + 59), ago(24 * 60)]).toEqual([
      '방금',
      '방금',
      '1분 전',
      '59분 전',
      '1시간 전',
      '23시간 전',
      '12월 20일',
    ]);
    expect(formatWaitEnd('2026-12-21T12:09:30.000Z', now)).toBe('12월 21일 오후 9:10');
    expect(formatWaitEnd('2026-12-21T12:09:00.000Z', now)).toBe('12월 21일 오후 9:09');
  });
});

describe('the answers as the screens draw them', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const ticket = {
    id: 't1',
    category: 'APPEAL',
    subject: '다시 봐 주세요',
    status: 'OPEN',
    relatedEntityId: 'r3',
    appealCategory: 'REPORT_RESULT',
    emailReplyConsent: true,
    lastMessageAt: '2026-12-21T11:48:00.000Z',
    closedAt: null,
    createdAt: '2026-12-20T03:00:00.000Z',
    updatedAt: '2026-12-21T11:48:00.000Z',
  } as const;

  it('draws a row with the time of its last message', () => {
    expect(toInquiryRows([ticket], now)).toEqual([
      {
        id: 't1',
        category: 'APPEAL',
        subject: '다시 봐 주세요',
        status: 'OPEN',
        lastAt: '12분 전',
      },
    ]);
  });

  it("tells a report's appeal from a measure's, and an appeal that names no record", () => {
    const about = (patch: object) =>
      toInquiryDetail({ ticket: { ...ticket, ...patch }, messages: [] }, now).appealOf;
    expect(about({})).toBe('report');
    expect(about({ appealCategory: 'SANCTION' })).toBe('measure');
    expect(about({ appealCategory: 'SANCTION', relatedEntityId: null })).toBeNull();
    expect(about({ category: 'BUG', appealCategory: null })).toBeNull();
  });
});
