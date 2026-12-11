import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { useLoginRedirectTarget } from '../useLoginRedirectTarget';

let nextTarget: string | null = null;

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === 'next' ? nextTarget : null),
  }),
}));

describe('useLoginRedirectTarget', () => {
  beforeEach(() => {
    nextTarget = null;
  });

  it('보호 화면 next=/main을 그대로 따른다', () => {
    nextTarget = '/main';

    const { result } = renderHook(() => useLoginRedirectTarget());

    expect(result.current).toBe('/main');
  });

  it('외부 URL이나 미허용 경로는 도착 화면으로 fallback한다', () => {
    nextTarget = 'https://evil.example/main';
    expect(renderHook(() => useLoginRedirectTarget()).result.current).toBe(AUTH_ARRIVAL_PATH);

    nextTarget = '/profile';
    expect(renderHook(() => useLoginRedirectTarget()).result.current).toBe(AUTH_ARRIVAL_PATH);
  });
});
