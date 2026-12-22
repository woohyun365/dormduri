'use client';

import { createContext, useContext } from 'react';

/**
 * The calls about the notices a member closed. They can renew the login cookies, so a page that logs out stops them
 * first, as it cuts its own session check, and lets them go on when the logout failed.
 */
export type NoticeRecordControl = {
  readonly stopRecord: () => void;
  readonly allowRecord: () => void;
};

const Control = createContext<NoticeRecordControl>({
  stopRecord: () => undefined,
  allowRecord: () => undefined,
});

export const NoticeRecord = Control.Provider;

export function useNoticeRecord() {
  return useContext(Control);
}
