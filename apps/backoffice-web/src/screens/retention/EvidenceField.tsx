import { TextField } from '@/ui/fields';

/** The number of the document a hold request rests on. */
export function EvidenceField({ id }: { readonly id: string }) {
  return (
    <TextField
      id={id}
      name="evidence"
      label="근거 문서 번호"
      hint="한글·영문·숫자와 . _ / - 만 64자까지 쓸 수 있습니다. 사용자 개인정보는 쓰지 마세요."
      autoComplete="off"
      required
      maxLength={64}
      pattern="[A-Za-z0-9가-힣._\/\-]{1,64}"
    />
  );
}
