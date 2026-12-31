import { ACCOUNT_WITHDRAWAL_ALREADY_RUN_CODE } from '@repo/account-contract';

/** Taking a withdrawal request back: not asked, asked in the window, running, or refused and why. */
export type WithdrawalCancelState = 'idle' | 'asking' | 'pending' | 'executed' | 'failed';

/** What a refused cancel means: the operators ran it, no request is open any more, or it did not go through. */
export function mapCancelRefusal(refusal: {
  readonly code?: string;
}): 'executed' | 'closed' | 'failed' {
  if (refusal.code === ACCOUNT_WITHDRAWAL_ALREADY_RUN_CODE) return 'executed';
  return refusal.code === 'ACCOUNT_WITHDRAWAL_NOT_REQUESTED' ? 'closed' : 'failed';
}

// The question bears on the member's account, so it speaks formally; the buttons and why it did not work do not
// (fe.ds.copy-style).
export const withdrawalCancelCopy = {
  action: '탈퇴 요청 철회하기',
  confirm: {
    title: '탈퇴 요청을 철회하시겠습니까?',
    detail: '이 문의는 닫히고 계정은 그대로 남습니다.',
    dismiss: '닫기',
    submit: '철회하기',
  },
  running: '철회하는 중',
  executed: {
    title: '탈퇴 요청을 철회할 수 없어요',
    detail: '운영팀이 이미 탈퇴를 실행했어요.',
  },
  failed: { title: '탈퇴 요청을 철회하지 못했어요', detail: '잠시 후 다시 눌러 주세요.' },
} as const;
