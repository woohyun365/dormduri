import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { ChoiceGroup } from '../form';
import { QuestionDialog, ReadingDialog } from '../overlay';
import { inAuthRoot } from './authRootDecorator';

// The question window, as leaving signup uses it.
function Question() {
  return (
    <QuestionDialog
      title="가입을 그만둘까요?"
      description="지금까지 입력한 내용이 사라져요."
      cancel="계속하기"
      confirm="그만두기"
      onCancel={() => {}}
      onConfirm={() => {}}
    />
  );
}

// The question window that asks something besides, as leaving the service uses it: on a low screen the list scrolls between
// the question and its answers.
const choices = Array.from({ length: 9 }, (_, at) => ({
  value: `${at + 1}`,
  label: `고를 수 있는 이유 ${at + 1}`,
}));
function LongQuestion() {
  const [value, setValue] = useState<string | null>(null);
  return (
    <QuestionDialog
      title="정말 그만둘까요?"
      description="그만두면 되돌릴 수 없어요."
      cancel="취소"
      confirm="그만두기"
      danger
      onCancel={() => {}}
      onConfirm={() => {}}
    >
      <ChoiceGroup
        look="rows"
        label="그만두는 이유(선택)"
        options={choices}
        value={value}
        onChange={setValue}
      />
    </QuestionDialog>
  );
}

// The reading window: the title at the head of the text, the close control in the bar over it.
function Reading() {
  return (
    <ReadingDialog title="서비스 이용약관" closeLabel="닫기" onDismiss={() => {}}>
      {Array.from({ length: 12 }, (_, at) => (
        <p key={at} className="text-body">
          제{at + 1}조 이 약관은 돔두리 서비스 이용에 필요한 사항을 정합니다. 회원은 약관과 운영
          정책을 지켜야 합니다.
        </p>
      ))}
    </ReadingDialog>
  );
}

const meta = {
  title: 'UI/Dialogs',
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '화면 위 창: 확인 창과 읽기 창(닫기는 위 막대에 남고 제목과 본문이 스크롤). 확인 창은 모든 폭에서 화면 가운데에 서고(Owner 2026-12-29) 두 단추가 나란하며, 이름이 길면 위아래로 놓입니다. 물을 것이 더 있는 확인 창은 화면 위아래의 좁은 가장자리만 남기고 커지며, 그래도 다 안 보이면 제목과 단추 사이의 목록만 스크롤하고 글이 더 있는 쪽 끝이 흐려집니다(Owner 2027-01-01). 읽기 창은 휴대폰에서 화면을 채우고 md부터 가운데에 섭니다. 인증·법적 문서·서비스 화면이 함께 씁니다.',
      },
    },
  },
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const QuestionDark: Story = {
  name: '확인 창 · 어두운 판',
  render: () => <Question />,
  decorators: [inAuthRoot('dark')],
};
export const QuestionLight: Story = {
  name: '확인 창 · 밝은 판',
  render: () => <Question />,
  decorators: [inAuthRoot('light')],
};
export const LongQuestionDark: Story = {
  name: '확인 창 · 물을 것이 더 있음 · 어두운 판',
  render: () => <LongQuestion />,
  decorators: [inAuthRoot('dark')],
};
export const LongQuestionLight: Story = {
  name: '확인 창 · 물을 것이 더 있음 · 밝은 판',
  render: () => <LongQuestion />,
  decorators: [inAuthRoot('light')],
};
export const ReadingDark: Story = {
  name: '읽기 창 · 어두운 판',
  render: () => <Reading />,
  decorators: [inAuthRoot('dark')],
};
export const ReadingLight: Story = {
  name: '읽기 창 · 밝은 판',
  render: () => <Reading />,
  decorators: [inAuthRoot('light')],
};
