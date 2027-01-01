import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { TextAreaField } from '../form';
import { inAuthRoot } from './authRootDecorator';

function Area(
  props: Omit<Parameters<typeof TextAreaField>[0], 'value' | 'onChange'> & { initial?: string },
) {
  const { initial = '', ...field } = props;
  const [value, setValue] = useState(initial);
  return <TextAreaField {...field} value={value} onChange={setValue} />;
}

// The several-line box of the service forms in FormField's look: empty, written with the count, an error, off.
function AreaStates() {
  return (
    <div className="flex max-w-110 flex-col gap-6">
      <Area
        label="문의 내용"
        placeholder="겪은 일과 바라는 점을 적어 주세요."
        maxLength={2000}
        hint="0/2000"
      />
      <Area
        label="문의 내용"
        initial="로그인한 기기 화면에서 기기 이름이 보이지 않아요."
        maxLength={2000}
        hint="29/2000"
      />
      <Area label="문의 내용" error="문의 내용을 적어 주세요." hint="0/2000" />
      <Area label="문의 내용" initial="보낸 문의는 고칠 수 없어요." disabled />
      <Area
        label="아쉬웠던 점(선택)"
        short
        placeholder="어떤 점이 아쉬웠는지 알려 주세요"
        maxLength={200}
        hint="이름이나 연락처는 쓰지 말아 주세요."
        count="0/200"
      />
      <Area
        label="추가 문의"
        placeholder="더 궁금한 점을 적어 주세요"
        action={
          <button
            type="button"
            className="inline-flex size-target-primary items-center justify-center rounded-full border-2 border-transparent bg-brand-solid bg-clip-padding text-fg-on-brand focus-visible:focus-ring"
          >
            <ArrowUp aria-hidden="true" className="size-5 shrink-0" />
            <span className="sr-only">보내기</span>
          </button>
        }
      />
    </div>
  );
}

const meta = {
  title: 'UI/TextAreaField',
  component: AreaStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '여러 줄 입력 칸(FormField와 같은 모양): 이름 아래 칸, 쓴 만큼 늘다가 정한 높이부터 스크롤, 칸 아래 오류와 오른쪽 글자 수. 꺼진 칸은 고칠 수 없습니다. 몇 마디만 쓰는 낮은 칸은 안내가 칸 아래 왼쪽, 글자 수가 오른쪽에 있습니다. 보내기 단추가 함께 있는 칸은 어느 폭에서나 한 줄로 시작하고 둥근 단추가 칸 안 오른쪽 아래에 있습니다.',
      },
    },
  },
} satisfies Meta<typeof AreaStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
