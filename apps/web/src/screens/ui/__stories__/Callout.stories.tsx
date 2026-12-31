import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { inlineLink } from '../controls';
import { Callout, FormMessage } from '../form';
import { inAuthRoot } from './authRootDecorator';

function CalloutTones() {
  return (
    <div className="flex max-w-110 flex-col gap-4">
      <FormMessage>이메일 또는 비밀번호를 확인해 주세요.</FormMessage>
      <Callout tone="danger" title="로그아웃하지 못했어요" detail="잠시 후 다시 시도해 주세요." />
      <Callout
        tone="caution"
        title="로그인이 잠시 지연되고 있어요."
        detail="잠시 후 다시 시도해 주세요."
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
          '알림 상자: 본문 곁에서 알릴 것. 위험(form 결과·막힘), 주의, 성공, 안내. 종류는 색만이 아니라 아이콘으로도 구분되고, 위험은 제목 글자도 빨간색입니다. 테두리 없이 옅은 바탕만 씁니다(Owner 2026-12-29). form 결과는 alert로 읽힙니다. 누른 단추 바로 위에서 말하는 바탕 없는 글은 UI/ResultNote이고, 탈퇴하기와 탈퇴 요청부터 씁니다(Owner 2026-12-31).',
      },
    },
  },
} satisfies Meta<typeof CalloutTones>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark', 'plain')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light', 'plain')] };
