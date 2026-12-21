import { loadCopy } from '../../ui/model/loadCopy';

// The settings hub's words. Each section names what its rows change; a row's line under its
// name is its value now or what the row is for. The profile, the blocks and the data request are the member's hub's
// (Owner SET-Q10, SET-Q11); the hub keeps the account, the legal documents and the service's information.
export const settingsCopy = {
  title: '설정',
  load: loadCopy('계정 정보를'),
  sections: {
    account: '계정·보안',
    legal: '약관·정책',
    about: '정보',
  },
  rows: {
    email: '로그인 이메일',
    password: '비밀번호 변경',
    devices: '로그인한 기기',
    delete: '탈퇴하기',
    terms: '이용약관',
    privacy: '개인정보 처리방침',
    about: '서비스 정보',
  },
  values: {
    aboutNote: '버전, 오픈소스 라이선스',
  },
  logout: '로그아웃',
  loggingOut: '로그아웃하고 있어요.',
  logoutFailed: '로그아웃하지 못했어요. 다시 눌러 주세요.',
} as const;

// The member's own profile page: the account-level values (PM-R1~R5) and where the season profile lives.
export const profileCopy = {
  title: '내 프로필',
  back: '내 정보',
  load: loadCopy('프로필을'),
  sections: { display: '표시 이름', academic: '학교·기본 정보' },
  rows: {
    nickname: '닉네임',
    campus: '캠퍼스',
    gender: '성별',
    college: '단과대',
    birthYear: '출생연도',
  },
  notes: {
    nicknameOpen: '30일에 한 번 바꿀 수 있어요.',
    nicknameCooldown: (date: string) => `${date}부터 다시 바꿀 수 있어요.`,
    nicknameSeason: '시즌 등록 중에는 바꿀 수 없어요.',
    askSupport: '바꾸려면 고객센터에 문의해 주세요.',
    collegeOpen: '학년도마다 한 번 정정할 수 있어요.',
    birthYearOpen: '첫 시즌 등록 전까지 정정할 수 있어요.',
    registrationLock: '시즌 등록 중에는 바꿀 수 없어요.',
    birthYearLocked: '시즌에 등록한 뒤로는 고객센터 문의로만 정정해요.',
    collegeExhausted: '이번 학년도 정정을 이미 했어요. 고객센터 문의로 정정해요.',
    cycleUnavailable: '지금은 정정할 수 없어요. 잠시 뒤 다시 확인해 주세요.',
  },
  season: {
    title: '생활 패턴·룸메 조건·자기소개는 시즌 프로필에서 써요.',
    detail: '시즌이 열리면 시즌 화면에서 쓰고, 등록하면 그 시즌 동안 잠겨요.',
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
  label: '새 닉네임',
  hint: '한글·영문 2~8자, 숫자 조합 가능',
  rule: '바꾸면 30일 동안 다시 바꿀 수 없어요. 이미 등록한 시즌의 이름은 그대로예요.',
  check: '중복 확인',
  checked: '확인 완료',
  checking: '닉네임을 확인하고 있어요.',
  available: '사용할 수 있는 닉네임이에요.',
  edited: '닉네임을 수정했어요. 다시 확인해 주세요.',
  unchecked: '닉네임 중복 확인을 완료해 주세요.',
  checkFailed: {
    title: '닉네임을 확인하지 못했어요',
    detail: '잠시 뒤 다시 확인해 주세요.',
  },
  submit: '바꾸기',
  saving: '바꾸고 있어요.',
  confirm: {
    title: '닉네임을 바꿀까요?',
    detail: (next: string) => `'${next}'${withRo(next)} 바꾸면 30일 동안 다시 바꿀 수 없어요.`,
    confirm: '바꾸기',
    cancel: '취소',
  },
  saved: {
    title: '닉네임을 바꿨어요.',
    detail: (date: string) => `${date}부터 다시 바꿀 수 있어요.`,
  },
  backToProfile: '내 프로필로',
  errors: {
    format: '한글이나 영문 한 가지로 2~8자를 써 주세요. 숫자는 함께 쓸 수 있어요.',
    taken: '이미 사용 중인 닉네임이에요.',
    notAllowed: '쓸 수 없는 닉네임이에요. 다른 닉네임을 써 주세요.',
    same: '지금 닉네임과 같아요.',
    failed: '닉네임을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  },
  locked: {
    cooldown: (date: string) => ({
      title: '지금은 닉네임을 바꿀 수 없어요.',
      detail: `마지막으로 바꾼 지 30일이 지나야 해요. ${date}부터 바꿀 수 있어요.`,
    }),
    season: {
      title: '시즌 등록 중에는 닉네임을 바꿀 수 없어요.',
      detail: '등록한 시즌의 프로필 이름이 바뀌지 않도록 시즌이 끝날 때까지 잠겨요.',
    },
  },
} as const;

// The member's own hub the bar's person icon opens (Owner SET-Q10): the profile, the activity pages with the data
// request beside the help center, and the safety pages.
export const meCopy = {
  title: '내 정보',
  load: loadCopy('프로필을'),
  profileLink: '내 프로필',
  sections: { activity: '내 활동', safety: '안전' },
  request: '내 정보 열람·정정 요청',
  requestNote: '고객센터 문의로 접수해요.',
} as const;

// The corrections of the college and the birth year (PM-R50~R54), in the nickname change's frame: the value now, the
// new one, the rule, and one question before it changes. A refusal that another try cannot change takes the form's place.
export const correctionCopy = {
  back: '내 프로필',
  submit: '정정하기',
  saving: '정정하고 있어요.',
  cancel: '취소',
  backToProfile: '내 프로필로',
  failed: '정정하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  college: {
    title: '단과대 정정',
    current: '지금 단과대',
    label: '새 단과대',
    placeholder: '단과대를 선택해요',
    rule: '단과대는 학년도마다 한 번 정정할 수 있어요. 이미 등록한 시즌의 단과대는 그대로예요.',
    required: '새 단과대를 선택해 주세요.',
    same: '지금 단과대와 같아요.',
    unavailable: '선택할 수 없는 단과대예요. 다시 선택해 주세요.',
    confirm: {
      title: '단과대를 정정할까요?',
      detail: (next: string) =>
        `'${next}'${withRo(next)} 정정하면 이번 학년도에는 다시 정정할 수 없어요.`,
    },
    saved: '단과대를 정정했어요.',
  },
  birthYear: {
    title: '출생연도 정정',
    current: '지금 출생연도',
    label: '새 출생연도',
    placeholder: '출생연도를 선택해요',
    rule: '출생연도는 첫 시즌 등록 전까지 정정할 수 있어요. 등록한 뒤로는 고객센터 문의로만 정정해요.',
    required: '새 출생연도를 선택해 주세요.',
    same: '지금 출생연도와 같아요.',
    unavailable: '선택할 수 없는 출생연도예요. 다시 선택해 주세요.',
    confirm: {
      title: '출생연도를 정정할까요?',
      detail: (next: string) => `${next}으로 정정해요. 첫 시즌에 등록하면 직접 바꿀 수 없어요.`,
    },
    saved: '출생연도를 정정했어요.',
  },
  blocked: {
    CURRENT_SEASON_REGISTRATION_LOCK: {
      title: '시즌 등록 중에는 정정할 수 없어요.',
      detail: '등록한 시즌의 프로필이 바뀌지 않도록 시즌이 끝날 때까지 잠겨요.',
    },
    BIRTH_YEAR_LOCKED_AFTER_REGISTRATION: {
      title: '출생연도를 직접 정정할 수 없어요.',
      detail: '시즌에 등록한 뒤로는 고객센터 문의로만 정정해요.',
    },
    COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED: {
      title: '이번 학년도 정정을 이미 했어요.',
      detail: '다음 학년도에 다시 정정할 수 있어요. 급하면 고객센터에 문의해 주세요.',
    },
    ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE: {
      title: '지금은 정정할 수 없어요.',
      detail: '잠시 뒤 다시 확인해 주세요.',
    },
  },
} as const;

// The service's own information: the version and the open source licenses the built service carries.
export const aboutCopy = {
  title: '서비스 정보',
  back: '설정',
  version: '버전',
  developmentVersion: '개발 판',
  licenses: '오픈소스 라이선스',
  licensesNote: '이 서비스가 쓰는 오픈소스 소프트웨어와 라이선스',
} as const;

export const licensesCopy = {
  title: '오픈소스 라이선스',
  back: '서비스 정보',
  intro: '이 서비스는 아래 오픈소스 소프트웨어를 쓰고, 각 라이선스를 따라요.',
  entry: (version: string, license: string) => `${version} · ${license}`,
} as const;
