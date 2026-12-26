import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import {
  AUTH_MAIL_FIXTURES,
  type AuthMailFixtureName,
} from '@/auth/test-support/auth-mail-fixtures';

// The confirmed auth mails as the API renders them (apps/api/src/user/auth/mail/__fixtures__, kept equal to the renderer
// by the API spec), each drawn as it is in frames as wide as the mail body gets on a phone (320, 375), a tablet (768)
// and a PC (1280). The stories render no mail of their own: a render change reaches them through the fixtures.

const frames = [
  { width: 320, name: '휴대폰 320' },
  { width: 375, name: '휴대폰 375' },
  { width: 768, name: '태블릿 768' },
  { width: 1280, name: 'PC 1280' },
] as const;

const mailNames: Record<AuthMailFixtureName, string> = {
  'signup-verification': '가입 인증 코드',
  'password-reset-verification': '비밀번호 재설정 인증 코드',
  'password-change-verification': '비밀번호 변경 인증 코드',
  'recovery-email-verification': '복구 이메일 인증 코드',
  'find-email-verification': '이메일 찾기 인증 코드',
  'password-changed': '비밀번호 변경 알림',
  'legal-revision-notice': '처리방침 개정 안내',
};

const mailOptions = Object.keys(AUTH_MAIL_FIXTURES) as AuthMailFixtureName[];

// The frame takes the height of the mail it holds, read from its document. It has no sandbox: the mail is the API's own
// rendered HTML in this repository with no script, and the Storybook check's axe reads inside the frame, which a
// sandbox that runs no script would block.
function MailFrame({ html, width, title }: { html: string; width: number; title: string }) {
  const [height, setHeight] = useState(480);
  return (
    <iframe
      title={title}
      srcDoc={html}
      width={width}
      height={height}
      className="box-content block shrink-0 border border-stroke-subtle bg-layer-default"
      onLoad={(event) => {
        const document = event.currentTarget.contentDocument;
        if (document) setHeight(document.body.scrollHeight);
      }}
    />
  );
}

function MailPreview({ mail }: { mail: AuthMailFixtureName }) {
  const rendered = AUTH_MAIL_FIXTURES[mail];
  return (
    <main className="flex flex-col gap-6 p-4 lg:p-section">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-2 font-bold">{mailNames[mail]}</h1>
        <p className="text-body-sm text-fg-muted break-keep">제목 「{rendered.subject}」</p>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        {frames.map((frame) => (
          <section
            key={frame.width}
            data-frame={frame.width}
            aria-label={frame.name}
            className="flex flex-col gap-2"
          >
            <h2 className="text-label font-bold text-fg-muted">{frame.name}</h2>
            <MailFrame
              html={rendered.html}
              width={frame.width}
              title={`${mailNames[mail]} · ${frame.name}`}
            />
          </section>
        ))}
      </div>
    </main>
  );
}

function MailText({ mail }: { mail: AuthMailFixtureName }) {
  return (
    <main className="flex flex-col gap-4 p-4 lg:p-section">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-2 font-bold">{mailNames[mail]} · 텍스트 본문</h1>
        <p className="text-body-sm text-fg-muted break-keep">
          HTML을 보이지 않는 메일 앱이 보이는 본문입니다.
        </p>
      </div>
      <pre className="whitespace-pre-wrap rounded-panel border border-stroke-subtle bg-layer-default p-4 text-body-sm">
        {AUTH_MAIL_FIXTURES[mail].text}
      </pre>
    </main>
  );
}

const meta = {
  title: 'Auth/Mail',
  component: MailPreview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '인증·개정 안내 메일. API가 렌더하고 렌더 결과 대조 test가 지키는 메일(제목·HTML·텍스트 본문)을 그대로 그립니다. 휴대폰 320·375, 태블릿 768, PC 1280 폭의 메일 본문 칸이고, 본문 열은 560px에서 멈추고 넓은 칸에서는 가운데에 섭니다. 색은 light만 씁니다. 인증 메일에는 누르는 link가 없습니다.',
      },
    },
  },
  args: { mail: 'signup-verification' },
  argTypes: { mail: { control: 'radio', options: mailOptions } },
} satisfies Meta<typeof MailPreview>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Signup: Story = { name: '가입 인증 코드' };

export const Reset: Story = {
  name: '비밀번호 재설정 인증 코드',
  args: { mail: 'password-reset-verification' },
};

export const ChangeCode: Story = {
  name: '비밀번호 변경 인증 코드',
  args: { mail: 'password-change-verification' },
};

export const RecoveryCode: Story = {
  name: '복구 이메일 인증 코드',
  args: { mail: 'recovery-email-verification' },
};

export const FindEmailCode: Story = {
  name: '이메일 찾기 인증 코드',
  args: { mail: 'find-email-verification' },
};

export const Changed: Story = { name: '비밀번호 변경 알림', args: { mail: 'password-changed' } };

export const Revision: Story = {
  name: '처리방침 개정 안내',
  args: { mail: 'legal-revision-notice' },
};

export const SignupText: Story = {
  name: '가입 인증 코드 · 텍스트 본문',
  render: (args) => <MailText {...args} />,
};

export const RevisionText: Story = {
  name: '처리방침 개정 안내 · 텍스트 본문',
  args: { mail: 'legal-revision-notice' },
  render: (args) => <MailText {...args} />,
};
