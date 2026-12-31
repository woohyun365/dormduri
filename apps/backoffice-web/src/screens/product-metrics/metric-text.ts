import {
  productMetricRate,
  type EntryChannel,
  type ProductMetricName,
  type ProductMetricsQuery,
  type ProductMetricsRange,
} from '@repo/product-metrics-contract';

export type Campus = NonNullable<ProductMetricsQuery['campus']>;

/** How many members there were at first and how many of them came back. */
export type MemberShare = { readonly initial: number; readonly stayed: number };

export const RANGE_NAMES: Record<ProductMetricsRange, string> = {
  FOUR_WEEKS: '최근 4주',
  TWELVE_WEEKS: '최근 12주',
  SEASON: '이번 시즌',
};

export const CAMPUS_NAMES: Record<Campus, string> = {
  CHUNCHEON: '춘천',
  SAMCHEOK: '삼척',
  DOGYE: '도계',
};

export const CHANNEL_NAMES: Record<EntryChannel, string> = {
  SEARCH: '검색',
  SOCIAL: 'SNS',
  COMMUNITY: '커뮤니티',
  MESSENGER: '메신저',
  PRINT: '포스터·전단',
  REFERRAL: '추천',
  AD: '광고',
  OTHER: '기타',
  UNKNOWN: '알 수 없음',
};

/** The name of a number that stays the sum of all campuses, so that it says so while a campus is chosen. */
export function allCampusName(name: string, campus: Campus | null): string {
  return campus === null ? name : `${name} · 전체 캠퍼스`;
}

/** The name of every metric on the page and what it counts. A metric of the contract without a line here does not compile. */
export const METRIC_TEXT: Record<
  ProductMetricName,
  { readonly name: string; readonly meaning: string }
> = {
  visited: {
    name: '방문',
    meaning: '로그인하지 않은 브라우저가 들어온 수입니다. 브라우저마다 하루에 한 번 셉니다.',
  },
  signup_opened: {
    name: '가입 화면 열기',
    meaning:
      '로그인하지 않은 브라우저가 가입 화면을 연 수입니다. 브라우저마다 하루에 한 번 셉니다.',
  },
  school_email_verified: {
    name: '학교 이메일 인증',
    meaning: '가입하면서 학교 이메일 인증을 끝낸 수입니다. 브라우저마다 하루에 한 번 셉니다.',
  },
  signed_up: {
    name: '가입 완료',
    meaning: '가입을 끝낸 회원 수입니다. 뒤에 탈퇴해도 줄지 않습니다.',
  },
  member_active: {
    name: '주간 활성 회원',
    meaning: '월요일부터 일요일까지 한 번이라도 접속한 회원 수입니다.',
  },
  member_stayed: {
    name: '남은 회원',
    meaning:
      '같은 주에 가입했거나 같은 시즌에 등록한 회원 가운데 그 주에도 접속한 회원입니다. 탈퇴한 회원은 남지 않은 것으로 셉니다.',
  },
  member_withdrew: { name: '탈퇴', meaning: '그 주에 탈퇴한 회원 수입니다.' },
  report_received: { name: '신고', meaning: '그 주에 받은 신고 수입니다.' },
  member_blocked: {
    name: '차단',
    meaning:
      '그 주에 회원이 다른 회원을 새로 차단한 수입니다. 다시 가입해 이어진 차단은 세지 않습니다.',
  },
};

export const TOO_FEW = '수가 적음';
export const NONE_YET = '아직 없음';
export const NOT_COUNTED = '세지 않음';
export const NO_SHARE = '없음';
export const NO_COUNTED_DAY = '센 날이 없습니다.';

export const count = (value: number, unit: string) => `${value.toLocaleString('ko-KR')}${unit}`;
export const countOrNot = (value: number | null, unit: string) =>
  value === null ? NOT_COUNTED : count(value, unit);

/** A share in whole percent, or null when the contract gives none: the base is too small, or smaller than its part. */
export function percent(part: number, base: number): string | null {
  const rate = productMetricRate({ part, base });
  return rate === null ? null : `${Math.round(rate * 100)}%`;
}

/** The signups of a channel or a link as a share of its visits, or why there is none. */
export function signupRate({
  visited,
  signedUp,
}: {
  readonly visited: number;
  readonly signedUp: number;
}): string {
  // More signups than visits: a browser that refuses cookies has no visit.
  return percent(signedUp, visited) ?? (signedUp > visited ? NO_SHARE : TOO_FEW);
}

/** `앞 4주보다 +12번` */
export function difference(now: number, before: number, unit: string, than: string): string {
  const change = now - before;
  if (change === 0) return `${than}보다 변화 없음`;
  return `${than}보다 ${change > 0 ? '+' : '-'}${count(Math.abs(change), unit)}`;
}

/** `110명 중 68명 (62%)`, without the share when the contract gives none. */
export function stayedText(share: MemberShare | null): string {
  if (share === null || share.initial === 0) return NONE_YET;
  const counts =
    share.stayed > share.initial
      ? `가입 때 ${count(share.initial, '명')}, 남은 ${count(share.stayed, '명')}`
      : `${count(share.initial, '명')} 중 ${count(share.stayed, '명')}`;
  const rate = percent(share.stayed, share.initial);
  return rate === null ? counts : `${counts} (${rate})`;
}

const partsOf = (day: string) => day.split('-').map(Number) as [number, number, number];

/** `3/1`, under a chart. */
export function shortDay(day: string): string {
  const [, month, date] = partsOf(day);
  return `${month}/${date}`;
}

/** `3월 1일` */
export function monthDay(day: string): string {
  const [, month, date] = partsOf(day);
  return `${month}월 ${date}일`;
}

/** `2027년 3월 1일` */
export function fullDay(day: string): string {
  return `${partsOf(day)[0]}년 ${monthDay(day)}`;
}

/** `2027년 3월 1일 ~ 5월 23일`, with the year again when it changed. */
export function daySpan(startsOn: string, endsOn: string): string {
  if (startsOn === endsOn) return fullDay(startsOn);
  const sameYear = partsOf(startsOn)[0] === partsOf(endsOn)[0];
  return `${fullDay(startsOn)} ~ ${sameYear ? monthDay(endsOn) : fullDay(endsOn)}`;
}
