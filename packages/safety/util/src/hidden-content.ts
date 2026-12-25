// What another member reads in place of a text that a content measure hides (docs/policies/incident-enforcement.md content
// status model). It says that the operating policy hid the text and never why. Every place that gives a season profile
// intro or a match request note to another member reads it through these functions; the author reads the original.
export const HIDDEN_INTRO_TEXT = '운영 정책에 따라 가린 소개입니다.';
export const HIDDEN_MATCH_REQUEST_NOTE_TEXT = '운영 정책에 따라 가린 메시지입니다.';

export function introForOthers(profile: { intro: string; introHiddenAt: Date | null }): string {
  return profile.introHiddenAt === null ? profile.intro : HIDDEN_INTRO_TEXT;
}

export function matchRequestNoteForOthers(request: {
  note: string | null;
  noteHiddenAt: Date | null;
}): string | null {
  return request.noteHiddenAt === null ? request.note : HIDDEN_MATCH_REQUEST_NOTE_TEXT;
}
