import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, screen, userEvent, within } from 'storybook/test';
import { inAuthRoot } from '@/screens/ui/__stories__/authRootDecorator';
import { Select } from '@/screens/ui/form';
import { pickerCopy } from '../../model/frameCopy';
import { collegeOptions } from '../../model/signupAcademic';
import { signupAcademicCopy } from '../../model/signupCopy';

const options = collegeOptions('CHUNCHEON');
type College = (typeof options)[number]['value'];

function College(
  props: Pick<Parameters<typeof Select>[0], 'error' | 'disabled'> & { initial?: College },
) {
  const { initial = null, ...state } = props;
  const [value, setValue] = useState<College | null>(initial);
  return (
    <Select
      {...state}
      label={signupAcademicCopy.collegeLabel}
      placeholder={signupAcademicCopy.collegePlaceholder}
      windowTitle={pickerCopy.title(signupAcademicCopy.collegeLabel)}
      closeLabel={pickerCopy.close}
      hint={'항목 아래에 붙는 설명이에요.'}
      options={options}
      value={value}
      onChange={setValue}
    />
  );
}

// The drawn select in every state, the first one ready to open.
function SelectStates() {
  return (
    <div className="flex min-h-120 max-w-110 flex-col gap-6">
      <College initial={options[0]?.value} />
      <College />
      <College error={signupAcademicCopy.collegeRequired} />
      <College disabled />
    </div>
  );
}

const meta = {
  title: 'Auth/Components/Select',
  component: SelectStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '직접 그린 선택 칸: 고른 값, 빈 칸, 오류, 꺼짐. 열면 휴대폰은 화면 가운데의 창, 768부터는 칸 옆 목록입니다. 목록이 더 있으면 창의 마지막 줄이 반쯤 보이며 옅어지고, 끝까지 넘기면 다 보입니다. 방향 키·Home·End로 옮기고 Enter나 Space로 고르며, Esc·바깥 누르기·뒤로 가기는 값을 그대로 두고 닫습니다.',
      },
    },
  },
} satisfies Meta<typeof SelectStates>;
export default meta;

type Story = StoryObj<typeof meta>;

async function openFirst(canvasElement: HTMLElement) {
  const [first] = within(canvasElement).getAllByRole('combobox');
  if (!first) throw new Error('no select drawn');
  await userEvent.click(first);
  await expect(screen.getByRole('listbox')).toBeVisible();
}

export const Dark: Story = { name: '닫힘 · dark', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '닫힘 · light', decorators: [inAuthRoot('light')] };
export const OpenedDark: Story = {
  name: '열림 · dark',
  decorators: [inAuthRoot('dark')],
  play: async ({ canvasElement }) => openFirst(canvasElement),
};
export const OpenedLight: Story = {
  name: '열림 · light',
  decorators: [inAuthRoot('light')],
  play: async ({ canvasElement }) => openFirst(canvasElement),
};
