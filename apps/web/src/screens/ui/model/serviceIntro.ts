// The service's opening lines: the landing hero, and the picture panel beside the login, signup and
// password-reset forms, which repeats the hero. One source, so a change reaches every screen.
export const serviceIntro = {
  // The title in two lines; the screens color the accent word.
  title: { lead: '기숙사 룸메이트,', accent: '생활패턴', rest: '부터 맞춰 보고 정해요' },
  // Word joiners keep 수면·생활습관 on one line; narrow phones broke it before the middle dot.
  body: '학교 이메일로 인증한 같은 기숙사 학생끼리 수면⁠·⁠생활습관을 항목별로 비교하고, 대화해 본 뒤 매칭을 정해요.',
} as const;
