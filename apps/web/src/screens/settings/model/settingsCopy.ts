import {
  DISPLAY_IDENTITY_NICKNAME_CHANGE_INTERVAL_DAYS as CHANGE_INTERVAL_DAYS,
  DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH,
  DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH,
} from '@repo/account-contract';
import { loadCopy } from '../../ui/model/loadCopy';

const NICKNAME_LENGTH = `${DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH}~${DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}자`;

// The settings hub's words. Each section names what its rows change; a row's line under its
// name is its value now or what the row is for. The profile, the blocks and the data request are the member's hub's
// (Owner 2026-12-16); the hub keeps the account, the legal documents and the service's information.
export const settingsCopy = {
  title: '설정',
  /** The page's name beside the settings' menu, where the menu holds the rest of the list. */
  menuTitle: '계정',
  load: loadCopy('계정 정보를'),
  sections: {
    account: '계정',
    info: '약관과 정보',
  },
  rows: {
    email: '로그인 이메일',
    password: '비밀번호 변경',
    recoveryEmail: '복구 이메일',
    devices: '로그인한 기기',
    thisDevice: '이 기기',
    delete: '탈퇴하기',
    terms: '이용약관',
    privacy: '개인정보 처리방침',
    about: '서비스 정보',
  },
  values: {
    recoveryNone: '등록하지 않음',
    devices: (count: number) => `${count}대`,
  },
  logout: '로그아웃',
  loggingOut: '로그아웃하고 있어요.',
  logoutFailed: { title: '로그아웃하지 못했어요', detail: '다시 눌러 주세요.' },
} as const;

// The member's own profile page: the account-level values (PM-R1~R5) and, where one cannot change now, why (Owner
// 2026-12-29). The rules of a value that can change are on the page that changes it.
export const profileCopy = {
  title: '내 프로필',
  load: loadCopy('프로필을'),
  sections: { display: '표시 이름', academic: '학교 정보' },
  rows: {
    nickname: '닉네임',
    campus: '캠퍼스',
    gender: '성별',
    college: '단과대',
    birthYear: '출생연도',
  },
  locks: {
    season: '시즌 등록 중에는 바꿀 수 없어요.',
    nicknameCooldown: (date: string) => `${date}부터 다시 바꿀 수 있어요.`,
    support: '고객센터에 문의하면 바꿀 수 있어요.',
    collegeUsed: '이번 학년도 정정을 이미 했어요. 고객센터에 문의하면 정정할 수 있어요.',
    noCycle: '다음 시즌 일정이 정해지면 정정할 수 있어요.',
  },
  birthYear: (year: number) => `${year}년`,
} as const;

// The nickname change page (PM-R14~R21).
// '로' after a vowel or ㄹ, '으로' after another final consonant, '(으)로' after a letter that is not Hangul.
function withRo(word: string): string {
  const code = word.codePointAt(word.length - 1) ?? 0;
  if (code < 0xac00 || code > 0xd7a3) return '(으)로';
  const final = (code - 0xac00) % 28;
  return final === 0 || final === 8 ? '로' : '으로';
}

export const nicknameCopy = {
  title: '닉네임 변경',
  back: '내 프로필',
  current: '지금 닉네임',
  label: '닉네임',
  clear: '닉네임 지우기',
  hint: `한글·영문 ${NICKNAME_LENGTH}, 숫자 조합 가능`,
  rule: `바꾸면 ${CHANGE_INTERVAL_DAYS}일 동안 다시 바꿀 수 없어요.`,
  checking: '닉네임을 확인하고 있어요.',
  checkFailed: {
    title: '닉네임을 확인하지 못했어요',
    detail: '잠시 후 다시 시도해 주세요.',
  },
  submit: '바꾸기',
  saving: '바꾸고 있어요.',
  confirm: {
    title: '닉네임을 바꿀까요?',
    detail: (next: string) =>
      `'${next}'${withRo(next)} 바꾸면 ${CHANGE_INTERVAL_DAYS}일 동안 다시 바꿀 수 없어요.`,
    confirm: '바꾸기',
    cancel: '취소',
  },
  saved: {
    title: '닉네임을 바꿨어요',
    detail: (date: string) => `${date}부터 다시 바꿀 수 있어요.`,
  },
  backToProfile: '내 프로필로',
  errors: {
    format: `한글이나 영문 한 가지로 ${NICKNAME_LENGTH}를 써 주세요. 숫자는 함께 쓸 수 있어요.`,
    taken: '이미 사용 중인 닉네임이에요.',
    notAllowed: '쓸 수 없는 닉네임이에요. 다른 닉네임을 써 주세요.',
    same: '지금 닉네임과 같아요.',
  },
  saveFailed: { title: '닉네임을 바꾸지 못했어요', detail: '잠시 후 다시 시도해 주세요.' },
  locked: {
    cooldown: (date: string) => ({
      title: '지금은 닉네임을 바꿀 수 없어요',
      detail: `마지막으로 바꾼 지 ${CHANGE_INTERVAL_DAYS}일이 지나야 해요. ${date}부터 바꿀 수 있어요.`,
    }),
    season: {
      title: '시즌 등록 중에는 닉네임을 바꿀 수 없어요',
      detail: '시즌이 끝난 뒤 다시 확인해 주세요.',
    },
  },
} as const;

// The member's own hub the bar's person icon opens (Owner 2026-12-16): the profile, the blocks and the data request.
export const meCopy = {
  title: '내 정보',
  load: loadCopy('프로필을'),
  profileLink: '프로필 보기',
  /** How many the member blocked, of a list read twenty at a time. */
  blocked: (count: number, more: boolean) => (more ? `${count}명 이상` : `${count}명`),
  request: '내 정보 열람·정정 요청',
  /** For a screen reader. */
  requestNote: '고객센터 문의로 접수해요.',
} as const;

const seasonLock = {
  title: '참여하는 동안에는 정정할 수 없어요',
  detail:
    '참여를 거두거나 이번 학기 일정이 모두 끝나면 정정할 수 있어요. 룸메이트가 정해졌으면 해제가 먼저예요. 거두면 이번 학기에는 다시 참여할 수 없어요.',
};

// The corrections of the college and the birth year (PM-R50~R54), and of the campus and the gender with a chance an
// operator opened (PM-R171), in the nickname change's frame: the value now, which is picked anew in its place, the rule,
// and one question before it changes. A refusal that another try cannot change takes the form's place.
export const correctionCopy = {
  back: '내 프로필',
  submit: '정정하기',
  saving: '정정하고 있어요.',
  cancel: '취소',
  backToProfile: '내 프로필로',
  failed: { title: '정정하지 못했어요', detail: '잠시 후 다시 시도해 주세요.' },
  college: {
    title: '단과대 정정',
    current: '지금 단과대',
    label: '단과대',
    placeholder: '단과대를 선택해요',
    rule: '단과대는 학년도마다 한 번 정정할 수 있어요.',
    same: '지금 단과대와 같아요.',
    unavailable: '선택할 수 없는 단과대예요. 다시 선택해 주세요.',
    confirm: {
      title: '단과대를 정정할까요?',
      detail: (next: string) =>
        `'${next}'${withRo(next)} 정정하면 이번 학년도에는 다시 정정할 수 없어요.`,
    },
    saved: '단과대를 정정했어요',
  },
  birthYear: {
    title: '출생연도 정정',
    current: '지금 출생연도',
    label: '출생연도',
    placeholder: '출생연도를 선택해요',
    rule: '출생연도는 첫 시즌 등록 전까지 정정할 수 있어요. 등록한 뒤에는 고객센터에 문의해 주세요.',
    same: '지금 출생연도와 같아요.',
    unavailable: '선택할 수 없는 출생연도예요. 다시 선택해 주세요.',
    confirm: {
      title: '출생연도를 정정할까요?',
      detail: (next: string) =>
        `${next}으로 정정해요. 첫 시즌 등록 뒤에 다시 바꾸려면 고객센터에 문의해야 해요.`,
    },
    saved: '출생연도를 정정했어요',
  },
  campus: {
    title: '캠퍼스 정정',
    current: '지금 캠퍼스',
    label: '캠퍼스',
    placeholder: '캠퍼스를 선택해요',
    rule: '한 번만 정정할 수 있어요. 단과대도 새 캠퍼스에서 다시 선택해 주세요.',
    same: '지금 캠퍼스와 같아요.',
    unavailable: '선택할 수 없는 캠퍼스예요. 다시 선택해 주세요.',
    confirm: {
      title: '캠퍼스를 정정할까요?',
      detail: (next: string) =>
        `'${next}'${withRo(next)} 정정해요. 다시 바꾸려면 고객센터에 문의해야 해요.`,
    },
    saved: '캠퍼스를 정정했어요',
    /** A registered member withdraws first (PM-R172), in place of `blocked`'s own words. */
    seasonLock,
  },
  /** The college of the new campus, picked with it. */
  campusCollege: {
    label: '새 캠퍼스의 단과대',
    placeholder: '단과대를 선택해요',
    missing: '새 캠퍼스의 단과대를 선택해 주세요.',
    unavailable: '선택할 수 없는 단과대예요. 다시 선택해 주세요.',
  },
  gender: {
    title: '성별 정정',
    current: '지금 성별',
    label: '성별',
    placeholder: '성별을 선택해요',
    rule: '한 번만 정정할 수 있어요.',
    same: '지금 성별과 같아요.',
    unavailable: '선택할 수 없는 성별이에요. 다시 선택해 주세요.',
    confirm: {
      title: '성별을 정정할까요?',
      detail: (next: string) =>
        `'${next}'${withRo(next)} 정정해요. 다시 바꾸려면 고객센터에 문의해야 해요.`,
    },
    saved: '성별을 정정했어요',
    seasonLock,
  },
  blocked: {
    CURRENT_SEASON_REGISTRATION_LOCK: {
      title: '시즌 등록 중에는 정정할 수 없어요',
      detail: '시즌이 끝난 뒤 다시 확인해 주세요.',
    },
    BIRTH_YEAR_LOCKED_AFTER_REGISTRATION: {
      title: '출생연도를 직접 정정할 수 없어요',
      detail: '시즌에 등록한 뒤로는 고객센터 문의로만 정정해요.',
    },
    COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED: {
      title: '이번 학년도 정정을 이미 했어요',
      detail: '다음 학년도에 다시 정정할 수 있어요. 그 전에 바꿔야 하면 고객센터에 문의해 주세요.',
    },
    ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE: {
      title: '지금은 정정할 수 없어요',
      detail: '다음 시즌 일정이 정해지면 정정할 수 있어요.',
    },
    OPERATOR_GRANT_REQUIRED: {
      title: '직접 정정할 수 없어요',
      detail: '고객센터에 문의하면 정정할 수 있어요.',
    },
  },
} as const;

// The optional recovery address (Owner 2026-12-16: it only tells the login address on the email finding page).
// Its own consent is asked here, separate from the signup's required ones, with what is kept, why and how long.
export const recoveryEmailCopy = {
  title: '복구 이메일',
  load: loadCopy('복구 이메일을'),
  label: '복구 이메일',
  placeholder: 'name@example.com',
  hint: '로그인 이메일을 찾을 때 쓸 주소예요. 학교 이메일은 안 돼요.',
  consent: {
    title: '[선택] 개인정보 수집·이용 동의',
    items: [
      ['항목', '복구 이메일 주소'],
      ['목적', '이메일 찾기에서 로그인 이메일 안내'],
      ['보유 기간', '지우거나 탈퇴할 때까지'],
    ],
    check: '위 내용에 동의합니다(선택)',
    hint: '동의하지 않아도 서비스를 이용할 수 있습니다. 이메일 찾기만 이용할 수 없습니다.',
    // Why the button is off, told to a screen reader alone.
    reason: '복구 이메일을 쓰려면 위 내용에 동의해 주세요.',
  },
  request: '인증 코드 받기',
  requesting: '인증 코드를 보내고 있어요.',
  codeAddress: '받는 주소',
  errors: {
    format: '이메일 주소 형식을 확인해 주세요.',
    school: '학교 이메일은 복구 이메일로 쓸 수 없어요. 다른 주소를 적어 주세요.',
    deleted: {
      title: '지금 주소가 지워져 바꾸지 못했어요',
      detail: '동의하고 다시 등록해 주세요.',
    },
    inUse: '다른 계정에서 복구 이메일로 쓰고 있는 주소예요. 다른 주소를 적어 주세요.',
  },
  registered: {
    saved: '복구 이메일을 등록했어요',
    replaced: '복구 이메일을 바꿨어요',
    change: '다른 주소로 바꾸기',
    delete: '복구 이메일 지우기',
  },
  replace: {
    current: '지금 복구 이메일',
    label: '새 복구 이메일',
    note: '동의한 목적과 기간 그대로 보관합니다. 새 주소를 확인하면 지금 주소는 바로 삭제합니다.',
    cancel: '바꾸지 않기',
  },
  deleteConfirm: {
    title: '복구 이메일을 지울까요?',
    detail: '지우면 이메일 찾기를 쓸 수 없어요.',
    confirm: '지우기',
    cancel: '그대로 두기',
    deleting: '지우고 있어요.',
    failed: { title: '지우지 못했어요', detail: '다시 눌러 주세요.' },
  },
  deleted: '복구 이메일을 지웠어요',
} as const;

// The service's own information: the version the built service carries.
export const aboutCopy = {
  title: '서비스 정보',
  version: '버전',
  developmentVersion: '개발 판',
} as const;
