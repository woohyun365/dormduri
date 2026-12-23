import { describe, expect, it, vi } from 'vitest';
import type { GlobalNoticeRepository } from '../repositories/global-notice.repository.js';
import type { NoticeDismissalRepository } from '../repositories/notice-dismissal.repository.js';
import { DismissGlobalNoticeCommand } from './dismiss-global-notice.command.js';

const input = { userId: 'user-1', noticeId: 'notice-1' };

function setup(state: { visible: boolean; added: boolean }) {
  const findPublishedById = vi.fn(() => Promise.resolve(state.visible ? { id: 'notice-1' } : null));
  const add = vi.fn(() => Promise.resolve(state.added));
  const command = new DismissGlobalNoticeCommand(
    { findPublishedById } as unknown as GlobalNoticeRepository,
    { add } as unknown as NoticeDismissalRepository,
  );
  return { command, add };
}

describe('DismissGlobalNoticeCommand', () => {
  it('보이는 공지를 닫은 기록을 남긴다', async () => {
    const { command, add } = setup({ visible: true, added: true });

    await expect(command.execute(input)).resolves.toBeUndefined();
    expect(add).toHaveBeenCalledExactlyOnceWith(input);
  });

  it('보이지 않는 공지는 기록하지 않고 없는 공지로 답한다', async () => {
    const { command, add } = setup({ visible: false, added: true });

    await expect(command.execute(input)).rejects.toMatchObject({
      response: { code: 'GLOBAL_NOTICE_NOT_FOUND' },
    });
    expect(add).not.toHaveBeenCalled();
  });

  it('확인한 뒤 지워진 공지도 없는 공지로 답한다', async () => {
    const { command } = setup({ visible: true, added: false });

    await expect(command.execute(input)).rejects.toMatchObject({
      response: { code: 'GLOBAL_NOTICE_NOT_FOUND' },
    });
  });
});
