import { useEffect, useLayoutEffect } from 'react';
import {
  createPreviousSeasonProfileResponse,
  createPublicProfileFull,
  createSeasonProfileDraftResponse,
} from '@/test/home-profile-detail-fixtures';

export type HomeStoryProfileMode = 'default' | 'counterpart-error';

export interface HomeStoryApiFixtureOptions {
  profileMode?: HomeStoryProfileMode;
}

type StoryFetchStore = {
  originalFetch: typeof fetch;
  refCount: number;
  options: Required<HomeStoryApiFixtureOptions>;
};

const HOME_STORY_FETCH_KEY = '__knuHomeTabStoryFetch__';
const useStoryFetchEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const defaultFixtureOptions: Required<HomeStoryApiFixtureOptions> = {
  profileMode: 'default',
};

export function useHomeStoryApiFixtures(options: HomeStoryApiFixtureOptions = {}) {
  const { profileMode } = options;

  useStoryFetchEffect(() => {
    if (typeof window === 'undefined') return;

    const globalStore = globalThis as typeof globalThis & {
      [HOME_STORY_FETCH_KEY]?: StoryFetchStore;
    };
    const resolvedOptions = resolveFixtureOptions({ profileMode });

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

      return originalFetch(input, init);
    };

    return () => releaseStoryFetchShim(globalStore);
  }, [profileMode]);
}

function resolveFixtureOptions(
  options: HomeStoryApiFixtureOptions,
): Required<HomeStoryApiFixtureOptions> {
  return {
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

function createStoryJsonResponse(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
