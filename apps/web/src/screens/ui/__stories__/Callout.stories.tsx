import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { inlineLink, secondaryButton } from '../controls';
import { Callout, FormMessage } from '../form';
import { inAuthRoot } from './authRootDecorator';

function CalloutTones() {
  return (
    <div className="flex max-w-110 flex-col gap-4">
      <FormMessage>이메일 또는 비밀번호를 확인해 주세요.</FormMessage>
      <Callout
        tone="danger"
        title="시즌 참여 중에는 탈퇴할 수 없어요."
        detail="시즌 참여를 철회할 수 있는지 먼저 확인하고, 철회할 수 없으면 시즌이 끝난 뒤 탈퇴해 주세요."
      />
      <Callout
        tone="caution"
        title="로그인이 잠시 지연되고 있어요."
        detail="잠시 후 다시 시도해 주세요."
      />
      <Callout tone="caution" title="로그인 상태를 확인하지 못했어요." />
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
        action={
          <button type="button" className={secondaryButton}>
            이메일 다시 입력
          </button>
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
          '알림 상자: 위험(form 결과·막힘), 주의, 성공, 안내. 종류는 색만이 아니라 아이콘으로도 구분되고, 위험은 제목 글자도 빨간색입니다. 주의·성공은 한눈에 읽히도록 선명한 외곽선이 있습니다(Owner 2026-12-12). form 결과는 alert로 읽힙니다.',
      },
    },
  },
} satisfies Meta<typeof CalloutTones>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
