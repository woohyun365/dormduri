import { z } from 'zod';
import { isoDateTimeStringSchema } from '../date/primitives.js';

/**
 * 임시조치로 숨긴 글을 쓴 회원 본인의 응답에만 싣는 안내.
 * 숨기지 않은 글과 다른 회원이 받는 응답에는 칸을 내지 않는다.
 * 신고인, 신고 id, 운영자 메모, 위험 등급은 싣지 않으며 strict object가 거절한다.
 */
export const contentMeasureNoticeSchema = z.strictObject({
  hiddenAt: isoDateTimeStringSchema,
  /** 조치 고지 목록에서 같은 임시조치를 가리키는 id. */
  enforcementNoticeId: z
    .string()
    .max(160)
    .regex(/^content-measure\.\S+$/),
});

export type ContentMeasureNotice = z.infer<typeof contentMeasureNoticeSchema>;
