// The arrival screen's words (/account): where a signed-in member lands until the Main screen opens.
// The title names the whole service, not one feature, and the line under it only asks to wait (Owner 2026-12-12:
// "'서비스 준비중이에요' 같은 표현", "설명도 간략하게 '첫 시작까지 잠시만 기다려주세요'처럼").
export const arrivalCopy = {
  title: '서비스 준비 중이에요',
  description: '첫 시작까지 잠시만 기다려 주세요.',
  logout: '로그아웃',
  loggingOut: '로그아웃하고 있어요.',
  // One sentence with only what to do; the red alert box and its mark say it failed (Owner 2026-12-12: "retry 포함해서
  // 한 문장으로", chosen "할 일만").
  logoutFailed: '잠시 후 다시 로그아웃해 주세요.',
} as const;
