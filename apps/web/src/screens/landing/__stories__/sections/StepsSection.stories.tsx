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
          '세 단계(01 찾기 · 02 대화 · 03 매칭): 한 자리에 고정된 단계 글과 휴대폰 예시 화면 두 개. 스크롤이 경계를 넘으면 앞 단계가 사라진 뒤 다음 단계가 나타나, 어디에서 멈춰도 한 단계만 보입니다. 움직임 줄이기와 낮은 화면에서는 위아래로 쌓입니다.',
      },
    },
  },
  decorators: [inLandingFrame],
} satisfies Meta<ComponentProps<typeof StepsSection>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
