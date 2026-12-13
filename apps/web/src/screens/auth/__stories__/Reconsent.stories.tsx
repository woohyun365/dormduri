import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { LegalPendingConsent } from '@repo/legal-contract';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { ReconsentScreen } from '../components/reconsent/ReconsentScreen';
import { reconsentCopy } from '../model/reconsentCopy';

function owed(
  kind: LegalPendingConsent['kind'],
  title: string,
  version: string,
): LegalPendingConsent {
  return {
    kind,
    document: {
      id: `${kind.toLowerCase()}-${version}`,
      kind,
      version,
      title,
      effectiveAt: `${version}T00:00:00+09:00`,
      lastModifiedAt: `${version}T00:00:00+09:00`,
      summaryItems: ['바뀐 조항과 이유를 첫머리에 적었어요.'],
      sections: [
        { type: 'heading', level: 2, text: '제1조 목적' },
        { type: 'paragraph', text: '이 문서는 돔두리 이용에 관한 사항을 정합니다.' },
      ],
    },
  };
}

const pending = [
  owed('TERMS_OF_SERVICE', '돔두리 이용약관', '2027-01-15'),
  owed('PERSONAL_DATA_COLLECTION_USE_CONSENT', '개인정보 수집·이용 동의', '2027-01-15'),
];
const ready = { status: 'ready', pending } as const;
const allChecked = Object.fromEntries(pending.map(({ document }) => [document.id, true]));

// The reconsent gate (frame A). Dark is the default palette (Owner 2026-12-09); the product page follows
// the OS color setting (auto).
const meta = {
  title: 'Auth/Page/Reconsent',
  component: ReconsentScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: `재동의 화면(\`/reconsent\`, 골격 A). 새 판이 시행된 문서마다 시행일·내용 보기·동의 checkbox를 두고, 모두 동의할 때까지 "${reconsentCopy.submit}"은 이유와 함께 꺼진 모양입니다. 규칙선 아래에는 로그아웃과 같은 크기의 빨간 글자·테두리 탈퇴하기만 둡니다(Owner 2026-12-09). 제품은 OS 색 설정(auto)을 따릅니다.`,
      },
    },
  },
  args: {
    documents: ready,
    checks: {},
    stale: false,
    result: null,
    submit: 'idle',
    focus: null,
    logout: 'idle',
    onCheck: fn(),
    onSubmit: fn(),
    onRetry: fn(),
    onLogout: fn(),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof ReconsentScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const OneChecked: Story = {
  name: '하나만 동의',
  args: { checks: { [pending[0]!.document.id]: true } },
};
export const AllChecked: Story = { name: '모두 동의', args: { checks: allChecked } };
export const Pending: Story = {
  name: '동의 기록 중',
  args: { checks: allChecked, submit: 'pending' },
};
export const Stale: Story = { name: '동의 내용 변경', args: { stale: true } };
export const Throttled: Story = {
  name: '요청 제한',
  args: { checks: allChecked, result: { kind: 'throttled', waitSeconds: 42 } },
};
export const Loading: Story = { name: '불러오는 중', args: { documents: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { documents: { status: 'unavailable' } },
};
export const UnavailableLight: Story = {
  name: '불러오지 못함 · light',
  args: { documents: { status: 'unavailable' }, palette: 'light' },
};
export const LogoutFailed: Story = { name: '로그아웃 실패', args: { logout: 'failed' } };
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
