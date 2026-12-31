import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { tallDangerButton } from '../controls';
import { ResultNote } from '../form';
import { inAuthRoot } from './authRootDecorator';

// Each note over the button it is about, as it stands on a page.
function ResultNotes() {
  return (
    <div className="flex max-w-110 flex-col gap-10">
      <div className="flex flex-col gap-4">
        <ResultNote
          tone="danger"
          title="탈퇴 요청을 보내지 못했어요"
          detail="네트워크를 확인한 뒤 다시 보내 주세요."
        />
        <button type="button" className={tallDangerButton}>
          탈퇴 요청 보내기
        </button>
      </div>
      <div className="flex flex-col gap-4">
        <ResultNote
          tone="caution"
          title="지금은 요청을 더 보낼 수 없어요"
          detail="오후 9:10부터 다시 보낼 수 있어요."
        />
        <button type="button" aria-disabled="true" className={tallDangerButton}>
          탈퇴 요청 보내기
        </button>
      </div>
    </div>
  );
}

const meta = {
  title: 'UI/ResultNote',
  component: ResultNotes,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '단추 곁의 글: 누른 일이 실패했거나 지금은 할 수 없는 이유를 그 단추 바로 위에서 말합니다. 바탕이 없고 아이콘, 색 제목, 회색 설명만 둡니다(Owner 2026-12-31). 종류는 색만이 아니라 아이콘으로도 구분되고 alert로 읽힙니다. 본문 곁에서 계속 알리는 말은 UI/Callout, 본문을 대신하는 말은 UI/Feedback의 가운데 그림입니다. 누른 곳이 목록의 줄이면 그 줄 아래에 두고, 휴대폰 화면 아래에 선 단추면 BottomAction의 note로 넘겨 함께 뜨게 합니다.',
      },
    },
  },
} satisfies Meta<typeof ResultNotes>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark', 'plain')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light', 'plain')] };
