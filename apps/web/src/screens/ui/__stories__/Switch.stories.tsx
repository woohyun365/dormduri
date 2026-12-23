import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { Switch } from '../form';
import { inAuthRoot } from './authRootDecorator';

function Row({ label, on, pending }: { label: string; on: boolean; pending?: boolean }) {
  const [checked, setChecked] = useState(on);
  return <Switch label={label} checked={checked} onChange={setChecked} pending={pending} />;
}

function SwitchStates() {
  return (
    <div className="flex max-w-110 flex-col gap-4">
      <Row label="켜짐" on />
      <Row label="꺼짐" on={false} />
      <Row label="저장하는 중(누르지 못함)" on pending />
    </div>
  );
}

const meta = {
  title: 'UI/Switch',
  component: SwitchStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '그 자리에서 바로 저장하는 설정 하나를 켜고 끔. 왼쪽에 이름, 오른쪽에 스위치. 켜짐은 색과 손잡이 자리로 함께 구분되고, 누를 곳은 높이 44px. 저장하는 동안에는 바꾼 쪽을 보이며 다시 누르지 못하고, 초점은 그대로 남음. form과 함께 보내는 선택은 Checkbox.',
      },
    },
  },
} satisfies Meta<typeof SwitchStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
