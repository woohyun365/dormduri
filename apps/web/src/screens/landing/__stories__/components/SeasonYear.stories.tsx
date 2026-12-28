import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { SeasonYear } from '../../components/SeasonYear';
import { inLandingPanel } from '../storyFrame';

const meta = {
  title: 'Landing/Components/SeasonYear',
  component: SeasonYear,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '시즌 그림: 한 해(1~12월)의 달 가운데 시즌이 열리는 달(1학기 1·2월, 2학기 7·8월)만 켜지고 그 아래에 시즌 이름이 있습니다. 휴대폰에서는 켜진 달 이름만 보입니다.',
      },
    },
  },
  decorators: [inLandingPanel],
} satisfies Meta<ComponentProps<typeof SeasonYear>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
