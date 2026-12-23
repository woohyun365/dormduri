import type { SignupFunnelResponse } from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstShort } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { TableRegion, TD, TH } from '@/ui/table';

/**
 * The sign-up steps of the last 7 and 30 days: null without `admin:user:read` (no card), `unavailable` when the read was
 * refused or could not be used.
 */
export type SignupFunnels =
  | { readonly week: SignupFunnelResponse; readonly month: SignupFunnelResponse }
  | 'unavailable'
  | null;

const STEPS = [
  { key: 'signedUpCount', label: '가입' },
  { key: 'emailVerifiedCount', label: 'email 인증' },
  { key: 'firstLoginCount', label: '첫 로그인' },
] as const;

function stepText(funnel: SignupFunnelResponse, key: (typeof STEPS)[number]['key']) {
  const value = funnel[key];
  const share =
    key === 'signedUpCount' || funnel.signedUpCount === 0
      ? ''
      : ` (${Math.round((value / funnel.signedUpCount) * 100)}%)`;
  return `${value.toLocaleString('ko-KR')}명${share}`;
}

export function SignupFunnel({ funnels }: { readonly funnels: Exclude<SignupFunnels, null> }) {
  if (funnels === 'unavailable') {
    return (
      <Card id="home-signup" title="가입 흐름">
        <Notice tone="warning" role="status">
          가입 흐름을 지금 읽지 못했습니다.
        </Notice>
      </Card>
    );
  }
  const { week, month } = funnels;
  return (
    <Card id="home-signup" title="가입 흐름">
      <TableRegion label="단계마다의 수">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={TH}>
                단계
              </th>
              <th scope="col" className={`${TH} text-right`}>
                최근 7일
              </th>
              <th scope="col" className={`${TH} text-right`}>
                최근 30일
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stroke-row">
            {STEPS.map((step) => (
              <tr key={step.key}>
                <th scope="row" className={`${TD} text-left font-normal`}>
                  {step.label}
                </th>
                {[week, month].map((funnel) => (
                  <td key={funnel.days} className={`${TD} text-right tabular-nums`}>
                    {stepText(funnel, step.key)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableRegion>
      <p className="text-caption text-fg-muted">
        {formatKstShort(week.measuredAt)} KST 기준이고 점검 계정은 뺐습니다. 지금은 email 인증을
        마쳐야 가입되므로 가입과 email 인증 수가 늘 같습니다.
      </p>
    </Card>
  );
}
