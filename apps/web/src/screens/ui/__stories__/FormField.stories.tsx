import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FormField } from '../form';
import { inAuthRoot } from './authRootDecorator';

function Field(
  props: Omit<Parameters<typeof FormField>[0], 'value' | 'onChange'> & { initial?: string },
) {
  const { initial = '', ...field } = props;
  const [value, setValue] = useState(initial);
  return <FormField {...field} value={value} onChange={setValue} />;
}

// Every state of the field the auth and account forms share, in one column at form width.
function FieldStates() {
  return (
    <div className="flex max-w-110 flex-col gap-6">
      <Field
        label="이메일"
        type="email"
        placeholder="example@kangwon.ac.kr"
        autoComplete="username"
      />
      <Field label="이메일" type="email" initial="student@kangwon.ac.kr" autoComplete="username" />
      <Field
        label="이메일"
        type="email"
        initial="student@example.com"
        error="강원대학교 이메일(@kangwon.ac.kr)을 입력해주세요."
      />
      <Field
        label="닉네임"
        initial="돔두리"
        done="사용할 수 있는 닉네임이에요."
        hint="한글·영문 2~8자, 숫자 조합 가능"
      />
      <Field
        label="비밀번호"
        type="password"
        initial="sample-password"
        autoComplete="current-password"
      />
      <Field label="비밀번호" type="password" initial="sample-password" disabled />
    </div>
  );
}

const meta = {
  title: 'UI/FormField',
  component: FieldStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '인증·계정 form이 함께 쓰는 입력 칸: 빈 칸, 채운 칸, 오류(빨간 경계와 아이콘·글), 통과한 확인(초록 아이콘·글), 도움말, 비밀번호(보기 단추), 꺼진 칸. focus는 파란 테두리 한 겹입니다.',
      },
    },
  },
} satisfies Meta<typeof FieldStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
