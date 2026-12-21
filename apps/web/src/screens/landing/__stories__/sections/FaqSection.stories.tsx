import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { FaqSection } from '../../components/sections/FaqSection';
import { landingFaqs } from '../faqFixtures';
import { inLandingFrame } from '../storyFrame';

const meta = {
  title: 'Landing/Sections/Faq',
  component: FaqSection,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '운영자가 랜딩에 올린 자주 묻는 질문과 고객센터 link. `/` route가 요청마다 읽어 넘기고, 질문이 없으면 이 절이 없습니다.',
      },
    },
  },
  decorators: [inLandingFrame],
  args: { items: landingFaqs },
} satisfies Meta<ComponentProps<typeof FaqSection>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
