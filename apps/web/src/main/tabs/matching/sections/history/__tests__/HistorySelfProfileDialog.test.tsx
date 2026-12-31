import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HistorySelfProfileDialog } from '../HistorySelfProfileDialog';

describe('HistorySelfProfileDialog', () => {
  it.each([
    ['NO_PREVIOUS_SEASON_PROFILE', '직전 시즌에 확인할 수 있는 내 시즌 프로필이 없어요.'],
    ['SEASON_PROFILE_NOT_FOUND', '이 시즌에서 확인할 수 있는 내 프로필이 없어요.'],
    ['PROFILE_NOT_AVAILABLE', '이 시즌 프로필 상세 정보를 더 이상 확인할 수 없어요.'],
  ] as const)('%s이면 매칭 기록은 그 시즌의 글을 보인다', (reason, words) => {
    render(
      <HistorySelfProfileDialog
        state={{
          status: 'success',
          target: { seasonId: 'season-1', seasonName: '지난 시즌' },
          profile: { detailState: 'EMPTY', reason, message: 'API가 보낸 글' },
          error: null,
        }}
        onClose={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.queryByText('API가 보낸 글')).not.toBeInTheDocument();
  });
});
