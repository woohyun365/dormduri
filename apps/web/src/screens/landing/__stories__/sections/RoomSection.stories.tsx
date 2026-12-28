import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { RoomSection } from '../../components/sections/RoomSection';
import { inLandingFrame } from '../storyFrame';

const meta = {
  title: 'Landing/Sections/Room',
  component: RoomSection,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '누르는 방: 생활 습관 다섯을 누르면 두 사람의 답이 바뀝니다. 페이지에서는 뒤의 방(등불, 창, 눈)도 함께 바뀝니다. 예시 답이고 실제 사용자 정보가 아닙니다.',
      },
    },
  },
  decorators: [inLandingFrame],
} satisfies Meta<ComponentProps<typeof RoomSection>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
