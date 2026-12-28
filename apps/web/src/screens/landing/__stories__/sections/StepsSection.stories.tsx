import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { StepsSection } from '../../components/sections/StepsSection';
import { inLandingFrame } from '../storyFrame';

const meta = {
  title: 'Landing/Sections/Steps',
  component: StepsSection,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '세 단계(01 찾기 · 02 대화 · 03 매칭): 한 자리에 고정되어 스크롤로 바뀌는 단계 글과 휴대폰 예시 화면 두 개. 움직임 줄이기와 낮은 화면에서는 위아래로 쌓입니다.',
      },
    },
  },
  decorators: [inLandingFrame],
} satisfies Meta<ComponentProps<typeof StepsSection>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
