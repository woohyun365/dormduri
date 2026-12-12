import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, screen, userEvent, within } from 'storybook/test';
import { inAuthRoot } from '@/screens/ui/__stories__/authRootDecorator';
import { AuthSelect } from '../../components/AuthSelect';
import { pickerCopy } from '../../model/frameCopy';
import { collegeOptions } from '../../model/signupAcademic';
import { signupAcademicCopy } from '../../model/signupCopy';

const options = collegeOptions('CHUNCHEON');
type College = (typeof options)[number]['value'];

function College(
  props: Pick<Parameters<typeof AuthSelect>[0], 'error' | 'disabled'> & { initial?: College },
) {
  const { initial = null, ...state } = props;
  const [value, setValue] = useState<College | null>(initial);
  return (
    <AuthSelect
      {...state}
      label={signupAcademicCopy.collegeLabel}
      placeholder={signupAcademicCopy.collegePlaceholder}
      sheetTitle={pickerCopy.title(signupAcademicCopy.collegeLabel)}
      closeLabel={pickerCopy.close}
      hint={signupAcademicCopy.collegeHint}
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
          '직접 그린 선택 칸: 고른 값, 빈 칸, 오류, 꺼짐. 열면 휴대폰은 아래에서 올라오는 판, 768부터는 칸 옆 목록입니다. 방향 키·Home·End로 옮기고 Enter나 Space로 고르며, Esc·바깥 누르기·뒤로 가기는 값을 그대로 두고 닫습니다.',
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
