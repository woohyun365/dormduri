import { useEffect, useLayoutEffect } from 'react';
import type { GlobalNotice, GlobalNoticePreview } from '@repo/shared/notices';
import {
  createPreviousSeasonProfileResponse,
  createPublicProfileFull,
  createSeasonProfileDraftResponse,
} from '@/test/home-profile-detail-fixtures';

export type HomeStoryOperationsMode = 'loaded' | 'notices-empty' | 'notices-error';
export type HomeStoryProfileMode = 'default' | 'counterpart-error';

export interface HomeStoryApiFixtureOptions {
  operationsMode?: HomeStoryOperationsMode;
  profileMode?: HomeStoryProfileMode;
}

type StoryFetchStore = {
  originalFetch: typeof fetch;
  refCount: number;
  options: Required<HomeStoryApiFixtureOptions>;
};

const HOME_STORY_FETCH_KEY = '__knuHomeTabStoryFetch__';
const ISO_NOW = '2026-07-03T00:00:00.000Z';
const useStoryFetchEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const defaultFixtureOptions: Required<HomeStoryApiFixtureOptions> = {
  operationsMode: 'loaded',
  profileMode: 'default',
};

export function useHomeStoryApiFixtures(options: HomeStoryApiFixtureOptions = {}) {
  const { operationsMode, profileMode } = options;

  useStoryFetchEffect(() => {
    if (typeof window === 'undefined') return;

    const globalStore = globalThis as typeof globalThis & {
      [HOME_STORY_FETCH_KEY]?: StoryFetchStore;
    };
    const resolvedOptions = resolveFixtureOptions({ operationsMode, profileMode });

    if (globalStore[HOME_STORY_FETCH_KEY]) {
      globalStore[HOME_STORY_FETCH_KEY].refCount += 1;
      globalStore[HOME_STORY_FETCH_KEY].options = resolvedOptions;
      return () => releaseStoryFetchShim(globalStore);
    }

    const originalFetch = window.fetch.bind(window);
    globalStore[HOME_STORY_FETCH_KEY] = {
      originalFetch: window.fetch,
      refCount: 1,
      options: resolvedOptions,
    };

    window.fetch = async (input, init) => {
      const store = globalStore[HOME_STORY_FETCH_KEY];
      const fixtureOptions = store?.options ?? defaultFixtureOptions;
      const request = resolveStoryRequest(input, init);
      const profileResponse = resolveProfileFixtureResponse(request, fixtureOptions.profileMode);
      if (profileResponse) return profileResponse;

      const operationsResponse = resolveOperationsFixtureResponse(
        request,
        fixtureOptions.operationsMode,
      );
      if (operationsResponse) return operationsResponse;

      return originalFetch(input, init);
    };

    return () => releaseStoryFetchShim(globalStore);
  }, [operationsMode, profileMode]);
}

function resolveFixtureOptions(
  options: HomeStoryApiFixtureOptions,
): Required<HomeStoryApiFixtureOptions> {
  return {
    operationsMode: options.operationsMode ?? defaultFixtureOptions.operationsMode,
    profileMode: options.profileMode ?? defaultFixtureOptions.profileMode,
  };
}

function releaseStoryFetchShim(
  globalStore: typeof globalThis & { [HOME_STORY_FETCH_KEY]?: StoryFetchStore },
) {
  const store = globalStore[HOME_STORY_FETCH_KEY];
  if (!store) return;

  store.refCount -= 1;
  if (store.refCount <= 0) {
    window.fetch = store.originalFetch;
    delete globalStore[HOME_STORY_FETCH_KEY];
  }
}

type StoryRequest = {
  method: string;
  pathname: string;
};

function resolveStoryRequest(input: Parameters<typeof fetch>[0], init?: RequestInit): StoryRequest {
  const rawUrl =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

  return {
    method: (
      init?.method ?? (typeof input === 'string' || input instanceof URL ? 'GET' : input.method)
    ).toUpperCase(),
    pathname: new URL(rawUrl, window.location.origin).pathname,
  };
}

function resolveProfileFixtureResponse(
  request: StoryRequest,
  profileMode: HomeStoryProfileMode,
): Response | null {
  if (request.method !== 'GET') return null;

  if (request.pathname === '/api/seasons/current/profile') {
    return createStoryJsonResponse(
      createSeasonProfileDraftResponse({
        state: 'REGISTRATION_FINALIZED',
        draftWritable: false,
        intro: '조용한 생활을 선호하고 서로의 생활 리듬을 존중하는 룸메를 찾고 있어요.',
      }),
    );
  }

  if (request.pathname === '/api/seasons/previous/profile') {
    return createStoryJsonResponse(createPreviousSeasonProfileResponse());
  }

  if (/^\/api\/profiles\/[^/]+$/.test(request.pathname)) {
    if (profileMode === 'counterpart-error') {
      return createStoryJsonResponse({ message: 'counterpart profile unavailable' }, 404);
    }

    return createStoryJsonResponse(
      createPublicProfileFull({
        id: decodeURIComponent(request.pathname.split('/').at(-1) ?? 'partner-user-1'),
        nickname: '민지',
        intro: '아침형 생활패턴이고, 조용한 방 분위기를 선호해요.',
        matchScore: 92,
      }),
    );
  }

  return null;
}

function resolveOperationsFixtureResponse(
  request: StoryRequest,
  operationsMode: HomeStoryOperationsMode,
): Response | null {
  if (
    !request.pathname.startsWith('/api/notices') &&
    !request.pathname.startsWith('/api/support') &&
    !request.pathname.startsWith('/api/reports') &&
    !request.pathname.startsWith('/api/enforcements')
  ) {
    return null;
  }

  if (request.pathname === '/api/notices' && request.method === 'GET') {
    if (operationsMode === 'notices-error') {
      return createStoryJsonResponse({ message: 'notices unavailable' }, 503);
    }

    return createStoryJsonResponse({
      items: operationsMode === 'notices-empty' ? [] : [createNoticePreview()],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
  }

  if (/^\/api\/notices\/[^/]+$/.test(request.pathname) && request.method === 'GET') {
    if (operationsMode === 'notices-error') {
      return createStoryJsonResponse({ message: 'notice unavailable' }, 503);
    }

    const notice = createNoticeDetail(
      decodeURIComponent(request.pathname.split('/').at(-1) ?? 'notice-1'),
    );
    return createStoryJsonResponse({ notice });
  }

  return createStoryJsonResponse({ message: 'story fixture not found' }, 404);
}

function createNoticePreview(): GlobalNoticePreview {
  return {
    id: 'story-notice-1',
    title: '2026년 2학기 시즌 운영 안내',
    summary: '운영 일정과 주요 기능 이용 가능 시간을 확인해주세요.',
    severity: 'INFO',
    publishedAt: ISO_NOW,
    expiresAt: null,
    maintenanceStartsAt: null,
    maintenanceEndsAt: null,
    createdAt: ISO_NOW,
    updatedAt: ISO_NOW,
  };
}

function createNoticeDetail(noticeId: string): GlobalNotice {
  return {
    ...createNoticePreview(),
    id: noticeId,
    body: '시즌 참여, 룸메 후보 탐색, 매칭 요청 가능 기간은 운영 일정에 따라 달라져요.\n학교 공식 기숙사 일정과 서비스 안내를 함께 확인해주세요.',
  };
}

function createStoryJsonResponse(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
