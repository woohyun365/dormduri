import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { secondaryButton } from '../controls';
import {
  Bar,
  DoneNotice,
  EmptyState,
  LoadFailure,
  LoadStatus,
  Skeleton,
  StatusBadge,
  WaitingMark,
  WordsBar,
} from '../feedback';
import { NothingHere } from '../feedback/NothingHere';
import type { PictureName } from '../feedback/pictures';
import { BlankPlainRow, PlainList } from '../list';
import { loadCopy } from '../model/loadCopy';
import { inAuthRoot } from './authRootDecorator';

const copy = loadCopy('문의를');

// The status pieces the activity pages share: a status word in a row, the empty list and a read that runs or has failed.
function FeedbackStates() {
  return (
    <div className="flex max-w-reading flex-col gap-8">
      <div className="flex flex-wrap gap-2">
        <StatusBadge tone="neutral">접수</StatusBadge>
        <StatusBadge tone="brand">답변 중</StatusBadge>
        <StatusBadge tone="caution">추가 정보 필요</StatusBadge>
        <StatusBadge tone="positive">답변 완료</StatusBadge>
        <StatusBadge tone="danger">제재 중</StatusBadge>
      </div>
      <EmptyState
        picture="envelope"
        title="아직 보낸 문의가 없어요"
        description="궁금한 점이나 불편한 점을 보내면 여기에서 답을 볼 수 있어요."
        action={
          <button type="button" className={secondaryButton}>
            문의하기
          </button>
        }
      />
      <LoadStatus status="loading" copy={copy}>
        <Skeleton>
          <PlainList>
            <BlankPlainRow
              label={<WordsBar of="닉네임" />}
              value={<Bar className="w-24" />}
              opens
            />
            <BlankPlainRow label={<WordsBar of="캠퍼스" />} value={<Bar className="w-24" />} />
          </PlainList>
        </Skeleton>
      </LoadStatus>
      <LoadStatus status="loading" copy={copy}>
        <WaitingMark />
      </LoadStatus>
      <LoadStatus status="unavailable" copy={copy} onRetry={() => {}} />
      <LoadFailure beside copy={copy.failed} onRetry={() => {}} />
    </div>
  );
}

const meta = {
  title: 'UI/Feedback',
  component: FeedbackStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '운영 화면이 함께 쓰는 상태 조각: 줄 끝 상태 낱말(색은 낱말에 더할 뿐 대신하지 않음), 빈 목록과 본문을 대신하는 말(그림·한 줄·다음 행동. 그림은 `ui/feedback/pictures.ts`의 이름으로 고름), 읽기의 두 상태(읽는 중의 자리, 실패와 다시 불러오기), 끝났다는 알약. 실패는 본문에 보일 것이 하나도 없으면 가운데 그림으로, 남는 것이 있으면 그 위 상자로 알립니다. 알약은 화면 위에 5초 떴다가 사라지고 내용을 밀지 않습니다. 읽는 중의 막대는 0.5초 뒤에 보이고 함께 천천히 밝아졌다 돌아옵니다. 비어 있을 수 있는 목록은 막대 대신 비워 두었다가 0.5초 뒤에 작은 원이 돕니다.',
      },
    },
  },
} satisfies Meta<typeof FeedbackStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark', 'plain')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light', 'plain')] };

// Every picture a page with nothing on it can have, with what it stands for.
const PICTURES: readonly [PictureName, string][] = [
  ['megaphone', '공지가 없을 때'],
  ['bell', '알림이 없을 때'],
  ['envelope', '남긴 문의가 없을 때'],
  ['magnifier', '찾는 것이 없을 때'],
  ['lock', '지금은 바꿀 수 없을 때'],
  ['shield', '신고·제재 기록이 없을 때'],
  ['blocked', '차단한 회원이 없을 때'],
  ['document', '없는 공지·문의·기록일 때'],
  ['unplugged', '불러오지 못했을 때'],
  ['tray', '그 밖에 비어 있을 때'],
];
function Pictures() {
  return (
    <ul className="grid max-w-reading grid-cols-1 gap-x-6 sm:grid-cols-2">
      {PICTURES.map(([picture, title]) => (
        <li key={picture}>
          <NothingHere picture={picture} title={title} />
        </li>
      ))}
    </ul>
  );
}
export const PicturesDark: Story = {
  name: '그림 · dark',
  render: () => <Pictures />,
  decorators: [inAuthRoot('dark', 'plain')],
};
export const PicturesLight: Story = {
  name: '그림 · light',
  render: () => <Pictures />,
  decorators: [inAuthRoot('light', 'plain')],
};

// The notice is fixed to the top of the window: these stories have a window of their own.
const done = (words: string, palette: 'dark' | 'light'): Story => ({
  parameters: { layout: 'fullscreen', docs: { story: { inline: false, height: '12rem' } } },
  render: () => (
    <div className="min-h-svh">
      <DoneNotice
        words={words}
        spoken=""
        shown
        palette={palette}
        onHold={() => {}}
        onDismiss={() => {}}
      />
    </div>
  ),
  decorators: [inAuthRoot(palette)],
});
export const Done: Story = { name: '끝났다는 알약', ...done('닉네임을 바꿨어요', 'light') };
export const DoneDark: Story = {
  name: '끝났다는 알약 · dark',
  ...done('닉네임을 바꿨어요', 'dark'),
};
export const DoneLong: Story = {
  name: '끝났다는 알약 · 긴 말',
  ...done('Samsung Internet · Android 태블릿에서 로그아웃했어요', 'light'),
};
