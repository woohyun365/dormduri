import { PRODUCT_METRIC_RATE_MIN_BASE } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { METRIC_TEXT, NO_SHARE, NOT_COUNTED } from './metric-text';

const NOTES = [
  '방문은 번, 가입은 명으로 셉니다. 한 사람이 여러 번 들어올 수 있어서 두 단계 사이의 비율은 사람 비율이 아닙니다.',
  `나누는 수가 ${PRODUCT_METRIC_RATE_MIN_BASE}보다 작으면 비율 없이 수만 보입니다.`,
  `가입이 방문보다 많으면 가입 비율은 '${NO_SHARE}'입니다. 쿠키를 막은 브라우저는 방문으로 세지 않습니다.`,
  '기간의 합과 비율은 방문과 가입을 모두 센 날만 더합니다.',
  `'${NOT_COUNTED}'은 0이 아닙니다. 그 기간을 세지 못했다는 뜻입니다.`,
  '점검용 계정과 통계에서 뺀 회원은 세지 않습니다.',
  '통계에서 뺀 회원이 탈퇴하고 다시 가입하면 새 계정은 다시 세집니다. 그때는 새 계정도 빼야 합니다. 절차는 infra/database/README.md의 break-glass 절에 있습니다.',
] as const;

/** The name and the meaning of every number of the page. */
export function HowCounted() {
  return (
    <Card id="how" title="세는 방법">
      <details>
        <summary className="w-fit cursor-pointer rounded-control text-label font-semibold text-fg-brand focus-ring">
          숫자마다 뜻 보기
        </summary>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-body md:grid-cols-2">
          {Object.values(METRIC_TEXT).map(({ name, meaning }) => (
            <div key={name}>
              <dt className="font-semibold text-fg-label">{name}</dt>
              <dd className="text-fg-description">{meaning}</dd>
            </div>
          ))}
        </dl>
        <ul className="mt-4 flex list-disc flex-col gap-1 pl-5 text-body text-fg-description">
          {NOTES.map((note) => (
            <li key={note} className="wrap-anywhere">
              {note}
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
