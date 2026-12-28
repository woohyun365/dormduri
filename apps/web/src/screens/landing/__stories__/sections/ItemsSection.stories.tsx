import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { ItemsSection } from '../../components/sections/ItemsSection';
import { inLandingFrame } from '../storyFrame';

const meta = {
  title: 'Landing/Sections/Items',
  component: ItemsSection,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '생활패턴 항목: 나·상대 두 생활패턴 카드를 끌어(휴대폰은 버튼으로) 겹쳐 보는 비교. 넓은 화면에서는 카드가 양쪽에서 들어와 스크롤로 겹칩니다.',
      },
    },
  },
  decorators: [inLandingFrame],
} satisfies Meta<ComponentProps<typeof ItemsSection>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
