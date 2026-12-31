'use client';

import { useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import { withdrawalRequestApi } from '@/safety/api/withdrawalRequestApi';
import {
  mapCancelRefusal,
  type WithdrawalCancel,
  type WithdrawalCancelState,
} from '@/screens/support';

/**
 * Takes the member's withdrawal request back once the window was answered. The window stays until the inquiry was read
 * again (`onClosed`), so it never shows as open after the request is gone. A request that was closed meanwhile, as from
 * another tab, reads the same way.
 */
export function useWithdrawalCancel({
  whileSending,
  sendAway,
  onClosed,
}: {
  whileSending: <Answer>(send: () => Promise<Answer>) => Promise<Answer>;
  sendAway: (refusal: AccountRefusal) => boolean;
  /** Shows the inquiry closed; `taken` when this page's cancel closed it. Answers whether it could. */
  onClosed: (taken: boolean) => Promise<boolean>;
}): WithdrawalCancel {
  const [state, setState] = useState<WithdrawalCancelState>('idle');

  async function run(): Promise<WithdrawalCancelState> {
    const answer: AccountResult<unknown> | null = await whileSending(() =>
      withdrawalRequestApi.cancel().catch(() => null),
    );
    if (!answer) return 'failed';
    if (!answer.ok && sendAway(answer)) return 'idle';
    const outcome = answer.ok ? 'closed' : mapCancelRefusal(answer);
    if (outcome !== 'closed') return outcome;
    return (await onClosed(answer.ok)) ? 'idle' : 'failed';
  }

  return {
    state,
    onAsk: () => setState('asking'),
    onDismiss: () => setState('idle'),
    onConfirm: () => {
      setState('pending');
      void run().then(setState);
    },
  };
}
