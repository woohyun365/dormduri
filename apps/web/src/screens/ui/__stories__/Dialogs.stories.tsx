import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useRef } from 'react';
import { primaryButton, secondaryButton } from '../controls';
import { QuestionDialog, ReadingDialog } from '../overlay';
import { inAuthRoot } from './authRootDecorator';

// The question window with the line over its title and the action that takes the focus (several notices, one at a
// time), as the service screens use it.
function Question() {
  const next = useRef<HTMLButtonElement>(null);
  return (
    <QuestionDialog
      title="12월 24일 새벽 점검"
      eyebrow="공지 2/3"
      description="새벽 2시부터 4시까지 서비스를 쓸 수 없어요. 점검이 끝나면 다시 이용할 수 있어요."
      onDismiss={() => {}}
      initialFocusRef={next}
      actions={
        <>
          <button type="button" className={`${secondaryButton} md:flex-1`}>
            이전 공지
          </button>
          <button ref={next} type="button" className={`${primaryButton} md:flex-1`}>
            다음 공지
          </button>
        </>
      }
    />
  );
}

// The reading window: the close control in the corner, the text scrolling under the title.
function Reading() {
  return (
    <ReadingDialog
      title="서비스 이용약관"
      eyebrow="2026년 12월 16일 시행"
      closeLabel="닫기"
      onDismiss={() => {}}
    >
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
          '화면 위 창: 확인 창(제목 위 작은 줄로 몇째 공지인지 알리고, 처음 초점을 받을 단추를 정함)과 읽기 창(모서리 닫기, 제목 아래 본문만 스크롤). 휴대폰에서는 아래에서, md부터 가운데에 섭니다. 인증·법적 문서·서비스 화면이 함께 씁니다.',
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
