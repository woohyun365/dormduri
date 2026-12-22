import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect, useState } from 'react';
import HomeTab from '../HomeTab';
import NoticesPageClient from '@/notices/NoticesPageClient';
import type { HomeStoryOperationsMode } from './home-story-api-fixtures';
import { homeStoryScenarios } from './home-story-scenarios';
import { useHomeStoryApiFixtures } from './home-story-api-fixtures';

type StoryRoute =
  { kind: 'home'; label: string } | { kind: 'notices'; label: string; noticeId?: string };

interface OperationsPageFlowProps {
  initialRoute: StoryRoute;
  operationsMode: HomeStoryOperationsMode;
}

function resolveStoryRouteFromHref(href: string): StoryRoute | null {
  const url = new URL(href, window.location.origin);
  if (url.pathname === '/main') return { kind: 'home', label: 'HomeTab' };
  if (url.pathname === '/notices') return { kind: 'notices', label: '/notices' };
  if (url.pathname.startsWith('/notices/')) {
    return {
      kind: 'notices',
      label: url.pathname,
      noticeId: decodeURIComponent(url.pathname.split('/').at(-1) ?? ''),
    };
  }
  return null;
}

function OperationsPageFlow({ initialRoute, operationsMode }: OperationsPageFlowProps) {
  return (
    <OperationsPageFlowState
      key={initialRoute.label}
      initialRoute={initialRoute}
      operationsMode={operationsMode}
    />
  );
}

function OperationsPageFlowState({ initialRoute, operationsMode }: OperationsPageFlowProps) {
  const [route, setRoute] = useState<StoryRoute>(initialRoute);

  useHomeStoryApiFixtures({
    operationsMode,
    profileMode: 'default',
  });

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor) return;

      const nextRoute = resolveStoryRouteFromHref(anchor.href);
      if (!nextRoute) return;

      event.preventDefault();
      setRoute(nextRoute);
    }

    document.addEventListener('click', handleClick, { capture: true });
    return () => document.removeEventListener('click', handleClick, { capture: true });
  }, []);

  return (
    <div className="min-h-screen bg-(--knu-background-alt)">
      <div className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 px-4 py-2 text-xs font-bold text-slate-600 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <span>Story route: {route.label}</span>
          {route.kind !== 'home' && (
            <button
              type="button"
              onClick={() => setRoute({ kind: 'home', label: 'HomeTab' })}
              className="rounded-full bg-slate-900 px-3 py-1.5 text-white"
            >
              HomeTab으로 돌아가기
            </button>
          )}
        </div>
      </div>

      {route.kind === 'home' && (
        <HomeTab
          dashboard={homeStoryScenarios.seasonOpenRegisteredPreview.dashboard}
          onNavigate={() => undefined}
          onOpenBuildingSelect={() => undefined}
          onDashboardRefresh={async () => undefined}
          onDeregisterSeasonParticipation={async () => undefined}
        />
      )}
      {route.kind === 'notices' && <NoticesPageClient initialNoticeId={route.noticeId} />}
    </div>
  );
}

const meta = {
  title: 'Main/HomeTab/Operations/Pages',
  component: OperationsPageFlow,
  parameters: {
    docs: {
      description: {
        component:
          'HomeTab의 공지사항 entry가 전용 SPA page(/notices)로 이어지는 흐름을 확인하는 story입니다. 고객센터(/support)는 Support/Page story가, 알림함(/notifications)은 Notifications/Page story가 그립니다. Storybook 안에서는 실제 route 이동 대신 story-local route state로 page를 전환합니다.',
      },
    },
  },
  argTypes: {
    initialRoute: { table: { disable: true } },
    operationsMode: { table: { disable: true } },
  },
} satisfies Meta<typeof OperationsPageFlow>;

export default meta;

type Story = StoryObj<typeof meta>;

function createOperationsPageStory(
  name: string,
  initialRoute: StoryRoute,
  operationsMode: HomeStoryOperationsMode,
  description: string,
): Story {
  return {
    name,
    args: { initialRoute, operationsMode },
    parameters: {
      docs: {
        description: { story: description },
      },
    },
  };
}

export const HomeEntryFlow = createOperationsPageStory(
  'HomeTab entry → dedicated pages',
  { kind: 'home', label: 'HomeTab' },
  'loaded',
  'HomeTab은 공지사항/문의하기 route entry만 보여주고, 목록/상세/error 상태는 전용 page가 담당합니다.',
);

export const NoticesWithOneNotice = createOperationsPageStory(
  'Notices / one notice',
  { kind: 'notices', label: '/notices' },
  'loaded',
  '공지사항 page에서 공개 공지 1개와 상세 article을 확인합니다.',
);

export const NoticesEmpty = createOperationsPageStory(
  'Notices / empty',
  { kind: 'notices', label: '/notices' },
  'notices-empty',
  '공개된 공지사항이 없을 때 전용 page empty state를 확인합니다.',
);

export const NoticesError = createOperationsPageStory(
  'Notices / error',
  { kind: 'notices', label: '/notices' },
  'notices-error',
  '공지사항 fetch 실패는 HomeTab이 아니라 /notices page error state에서 처리합니다.',
);
