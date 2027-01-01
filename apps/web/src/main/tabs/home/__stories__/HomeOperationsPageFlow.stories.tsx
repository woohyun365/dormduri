import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect } from 'react';
import HomeTab from '../HomeTab';
import { useHomeStoryApiFixtures } from './home-story-api-fixtures';
import { homeStoryScenarios } from './home-story-scenarios';

/** The pages the entries open; each has its own stories, so the link stays here. */
const operationsPages = ['/notices', '/support'];

function HomeOperationsEntries() {
  useHomeStoryApiFixtures({ profileMode: 'default' });

  useEffect(() => {
    function holdLink(event: MouseEvent) {
      const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]');
      if (anchor && operationsPages.includes(new URL(anchor.href).pathname)) event.preventDefault();
    }

    document.addEventListener('click', holdLink, { capture: true });
    return () => document.removeEventListener('click', holdLink, { capture: true });
  }, []);

  return (
    <div className="min-h-screen bg-(--knu-background-alt)">
      <HomeTab
        dashboard={homeStoryScenarios.seasonOpenRegisteredPreview.dashboard}
        onNavigate={() => undefined}
        onOpenBuildingSelect={() => undefined}
        onDashboardRefresh={async () => undefined}
        onDeregisterSeasonParticipation={async () => undefined}
      />
    </div>
  );
}

const meta = {
  title: 'Old/Main/HomeTab/Operations/Pages',
  component: HomeOperationsEntries,
  parameters: {
    docs: {
      description: {
        component:
          'HomeTab에서 공지사항(/notices)과 고객센터(/support)로 가는 입구를 확인하는 story입니다. 두 화면은 Notices/Page, Support/Page story가 그립니다.',
      },
    },
  },
} satisfies Meta<typeof HomeOperationsEntries>;

export default meta;

type Story = StoryObj<typeof meta>;

export const HomeEntryFlow: Story = {
  name: 'HomeTab entry → dedicated pages',
  parameters: {
    docs: {
      description: {
        story:
          'HomeTab은 공지사항/문의하기 route entry만 보여주고, 목록/상세/error 상태는 전용 page가 담당합니다.',
      },
    },
  },
};
