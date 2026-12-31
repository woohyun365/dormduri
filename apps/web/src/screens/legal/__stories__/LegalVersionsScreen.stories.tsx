import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { LegalVersionsScreen } from '../LegalVersionsScreen';
import {
  STORY_CHECKED_AT,
  privacyManyVersionsPage,
  privacyWithScheduledPage,
  termsPage,
} from './storyDocuments';
import { withStoryLinks } from './storyLinks';

const meta = {
  title: 'Legal/Versions',
  component: LegalVersionsScreen,
  tags: ['knu-layer', 'autodocs'],
  decorators: [withStoryLinks],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '/privacy/versions·/terms/versions 판 목록. 시행일 고르기의 맨 아래 link가 엽니다. 한 줄이 link 하나이고, 주요 변경 전체가 있는 그 판 주소를 엽니다.',
      },
      story: { inline: false, height: '640px' },
    },
  },
  args: { page: privacyManyVersionsPage(), source: { kind: 'published' } },
} satisfies Meta<typeof LegalVersionsScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Privacy: Story = { name: '개인정보 처리방침 · 판이 여섯 개' };

export const PrivacyScheduled: Story = {
  name: '처리방침 · 새 판 공지',
  args: { page: privacyWithScheduledPage },
};

export const TermsFirstVersion: Story = {
  name: '이용약관 · 첫 판',
  args: { page: termsPage },
};

export const LastConfirmed: Story = {
  name: '마지막으로 확인한 판 목록',
  args: { source: { kind: 'last-success', checkedAt: STORY_CHECKED_AT } },
};
