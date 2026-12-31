import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { StepScreens } from '../../components/StepScreens';
import { stepScreens } from '../../model/landingCopy';
import { inLandingPanel } from '../storyFrame';

const meta = {
  title: 'Landing/Components/StepScreens',
  component: StepScreens,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '단계마다 휴대폰 화면 두 개(390×844를 줄인 그림). 사람과 답은 예시입니다. 로그인 뒤 화면이 만들어지면 components/ExampleScreen.tsx에서 실제 그림으로 바꿉니다.',
      },
    },
  },
  decorators: [inLandingPanel],
  args: { screens: stepScreens.search },
  argTypes: { screens: { control: false } },
} satisfies Meta<ComponentProps<typeof StepScreens>>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Search: Story = { name: '01 찾기' };
export const Chat: Story = { name: '02 대화', args: { screens: stepScreens.chat } };
export const Match: Story = { name: '03 매칭', args: { screens: stepScreens.match } };
