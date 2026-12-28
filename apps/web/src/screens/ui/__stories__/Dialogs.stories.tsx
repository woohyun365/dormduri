import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { primaryButton, secondaryButton } from '../controls';
import { QuestionDialog, ReadingDialog } from '../overlay';
import { inAuthRoot } from './authRootDecorator';

// The question window, as leaving signup uses it.
function Question() {
  return (
    <QuestionDialog
      title="가입을 그만둘까요?"
      description="지금까지 입력한 내용이 사라져요."
      onDismiss={() => {}}
      actions={
        <>
          <button type="button" className={`${secondaryButton} md:flex-1`}>
            그만두기
          </button>
          <button type="button" className={`${primaryButton} md:flex-1`}>
            계속하기
          </button>
        </>
      }
    />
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
          '화면 위 창: 확인 창과 읽기 창(닫기는 위 막대에 남고 제목과 본문이 스크롤). 휴대폰에서 확인 창은 아래에서 올라오고 읽기 창은 화면을 채우며, md부터 둘 다 가운데에 섭니다. 인증·법적 문서·서비스 화면이 함께 씁니다.',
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
