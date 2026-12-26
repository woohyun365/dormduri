import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { LegalDocumentResponse, LegalPendingConsent } from '@repo/legal-contract';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import '@/styles/authFont';
import { ReconsentScreen } from '../components/reconsent/ReconsentScreen';
import { reconsentCopy } from '../model/reconsentCopy';

// The API seed's documents, as long as the ones in effect, under a version that takes effect later.
function owed(
  kind: LegalPendingConsent['kind'],
  seed: LegalDocumentResponse,
  version: string,
): LegalPendingConsent {
  return {
    kind,
    document: {
      ...seed,
      id: `${kind.toLowerCase()}-${version}`,
      version,
      effectiveAt: `${version}T00:00:00+09:00`,
      lastModifiedAt: `${version}T00:00:00+09:00`,
    },
  };
}

const bundle = seedActiveLegalDocumentsBundle();
const pending = [
  owed('TERMS_OF_SERVICE', bundle.termsOfService, '2027-01-15'),
  owed(
    'PERSONAL_DATA_COLLECTION_USE_CONSENT',
    bundle.personalDataCollectionUseConsent,
    '2027-01-15',
  ),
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
export const OneOwed: Story = {
  name: '문서 하나',
  args: { documents: { status: 'ready', pending: pending.slice(0, 1) } },
};
export const OneChecked: Story = {
  name: '하나만 동의',
  args: { checks: { [pending[0]!.document.id]: true } },
};
export const AllChecked: Story = { name: '모두 동의', args: { checks: allChecked } };
export const ReadDocument: Story = {
  name: '문서 내용 보기',
  play: async ({ canvasElement }) => {
    const { title } = pending[0]!.document;
    const [view] = within(canvasElement).getAllByRole('button', {
      name: new RegExp(reconsentCopy.view),
    });
    await userEvent.click(view!);
    await expect(screen.getByRole('dialog', { name: title })).toBeVisible();
  },
};
export const ReadDocumentLight: Story = {
  ...ReadDocument,
  name: '문서 내용 보기 · light',
  args: { palette: 'light' },
};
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
export const Slow: Story = { name: '느린 연결', args: { documents: { status: 'slow' } } };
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
