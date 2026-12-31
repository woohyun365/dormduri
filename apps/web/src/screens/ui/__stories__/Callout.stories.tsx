import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { inlineLink } from '../controls';
import { Callout, FormMessage } from '../form';
import { inAuthRoot } from './authRootDecorator';

function CalloutTones() {
  return (
    <div className="flex max-w-110 flex-col gap-4">
      <FormMessage detail="앞에 읽은 내용을 보이고 있어요.">알림을 불러오지 못했어요</FormMessage>
      <Callout
        tone="caution"
        title="운영팀이 확인을 요청했어요"
        detail="아래에 답을 남기면 이어서 확인해요."
      />
      <Callout
        tone="positive"
        title="비밀번호가 변경됐어요"
        detail="새 비밀번호로 다시 로그인해 주세요."
      />
      <Callout
        tone="info"
        title="인증 메일이 보이지 않나요?"
        detail={
          <>
            스팸함에도 없다면{' '}
            <a href="#sample" className={inlineLink}>
              이메일 주소
            </a>
            를 확인해 주세요.
          </>
        }
      />
    </div>
  );
}

const meta = {
  title: 'UI/Callout',
  component: CalloutTones,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '알림 상자: 본문 곁에서 계속 알릴 것. 위험, 주의, 성공, 안내. 종류는 색만이 아니라 아이콘으로도 구분되고, 위험은 제목 글자도 빨간색입니다. 테두리 없이 옅은 바탕만 씁니다(Owner 2026-12-29). 누른 일이 실패했거나 막힌 이유는 상자가 아니라 단추 곁의 글(UI/ResultNote)이고, 본문을 대신하는 말은 가운데 그림(UI/Feedback)입니다(Owner 2026-12-31).',
      },
    },
  },
} satisfies Meta<typeof CalloutTones>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark', 'plain')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light', 'plain')] };
