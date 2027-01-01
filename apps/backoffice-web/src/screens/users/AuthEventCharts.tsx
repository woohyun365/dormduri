import {
  AUTH_EVENT_MAX_DAYS,
  type AuthEventAccount,
  type AuthEventChartType,
  type AuthEventDailyResponse,
} from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { DailyBars, SeriesLegend, type BarSeries, type DailyRow } from '@/ui/chart/DailyBars';
import { Notice } from '@/ui/Notice';
import { TableRegion, TD, TH } from '@/ui/table';
import { CHART_TYPE_LABELS, EVENT_ACCOUNT_LABELS } from './member-labels';

const ACCOUNTS: readonly AuthEventAccount[] = ['MEMBER', 'SYNTHETIC', 'NONE'];
const TYPES = Object.keys(CHART_TYPE_LABELS) as AuthEventChartType[];
/** Whose event it is keeps its color in every chart. */
const SERIES: readonly BarSeries[] = [
  {
    key: 'MEMBER',
    label: EVENT_ACCOUNT_LABELS.MEMBER,
    fill: 'var(--color-chart-member)',
    mark: 'bg-chart-member',
  },
  {
    key: 'SYNTHETIC',
    label: EVENT_ACCOUNT_LABELS.SYNTHETIC,
    fill: 'var(--color-chart-synthetic)',
    mark: 'bg-chart-synthetic',
  },
  {
    key: 'NONE',
    label: EVENT_ACCOUNT_LABELS.NONE,
    fill: 'var(--color-chart-none)',
    mark: 'bg-chart-none',
  },
];
const NUMBER = `${TD} text-right tabular-nums`;
const count = (value: number) => value.toLocaleString('ko-KR');

/** Every day of the period, so a day without events keeps its place. */
function daysOf({ from, to }: AuthEventDailyResponse): string[] {
  const days: string[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}

type Line = { readonly date: string; readonly type: AuthEventChartType } & Readonly<
  Record<AuthEventAccount, number>
>;

function linesOf(daily: AuthEventDailyResponse): Line[] {
  const counts = new Map(
    daily.counts.map((row) => [`${row.date} ${row.type} ${row.account}`, row.count]),
  );
  const at = (date: string, type: string, account: string) =>
    counts.get(`${date} ${type} ${account}`) ?? 0;
  return daysOf(daily).flatMap((date) =>
    TYPES.map((type) => ({
      date,
      type,
      MEMBER: at(date, type, 'MEMBER'),
      SYNTHETIC: at(date, type, 'SYNTHETIC'),
      NONE: at(date, type, 'NONE'),
    })),
  );
}

const total = (line: Readonly<Record<AuthEventAccount, number>>) =>
  ACCOUNTS.reduce((sum, account) => sum + line[account], 0);

function CountTable({
  label,
  head,
  lines,
}: {
  readonly label: string;
  readonly head: readonly string[];
  readonly lines: readonly {
    readonly key: string;
    readonly names: readonly string[];
    readonly counts: Readonly<Record<AuthEventAccount, number>>;
  }[];
}) {
  return (
    <TableRegion label={label}>
      <table className="w-full border-t border-stroke-subtle">
        <thead>
          <tr>
            {head.map((name) => (
              <th key={name} scope="col" className={TH}>
                {name}
              </th>
            ))}
            {[...ACCOUNTS.map((account) => EVENT_ACCOUNT_LABELS[account]), '합계'].map((name) => (
              <th key={name} scope="col" className={`${TH} text-right`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stroke-row">
          {lines.map((line) => (
            <tr key={line.key}>
              {line.names.map((name, index) => (
                <td key={head[index]} className={`${TD} whitespace-nowrap tabular-nums`}>
                  {name}
                </td>
              ))}
              {ACCOUNTS.map((account) => (
                <td key={account} className={NUMBER}>
                  {count(line.counts[account])}
                </td>
              ))}
              <td className={`${NUMBER} font-semibold`}>{count(total(line.counts))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableRegion>
  );
}

/** Four kinds of events by day and by whose event it is: one small chart per kind, and the same counts as tables. */
export function AuthEventCharts({ daily }: { readonly daily: AuthEventDailyResponse }) {
  const lines = linesOf(daily);
  const byType = TYPES.map((type) => {
    const own = lines.filter((line) => line.type === type);
    const sum = (account: AuthEventAccount) => own.reduce((all, line) => all + line[account], 0);
    return {
      type,
      rows: own.map(({ date, MEMBER, SYNTHETIC, NONE }): DailyRow => ({
        date,
        MEMBER,
        SYNTHETIC,
        NONE,
      })),
      counts: { MEMBER: sum('MEMBER'), SYNTHETIC: sum('SYNTHETIC'), NONE: sum('NONE') },
    };
  });
  const withEvents = lines.filter((line) => total(line) > 0).reverse();
  return (
    <Card id="auth-event-daily" title="날짜별 수">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SeriesLegend series={SERIES} />
        <p className="text-caption text-fg-muted tabular-nums">
          {daily.from} ~ {daily.to} · 세로축은 칸마다 다릅니다.
        </p>
      </div>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        {byType.map(({ type, rows, counts }) => (
          <figure key={type} className="flex min-w-0 flex-col gap-2">
            <figcaption className="flex items-baseline justify-between gap-3">
              <h3 className="text-body font-semibold text-fg-neutral">{CHART_TYPE_LABELS[type]}</h3>
              <span className="text-label text-fg-description tabular-nums">
                {count(total(counts))}건
              </span>
            </figcaption>
            <DailyBars rows={rows} series={SERIES} />
          </figure>
        ))}
      </div>
      <CountTable
        label="종류마다의 합계"
        head={['종류']}
        lines={byType.map(({ type, counts }) => ({
          key: type,
          names: [CHART_TYPE_LABELS[type]],
          counts,
        }))}
      />
      <p className="text-caption text-fg-description">
        가입 전에 요청한 코드와 최근 {AUTH_EVENT_MAX_DAYS}일에 로그인·가입 기록이 없는 회원의 사건은
        &lsquo;계정 없음&rsquo;으로 셉니다.
      </p>
      {withEvents.length ? (
        <details>
          <summary className="cursor-pointer text-body font-semibold text-fg-brand focus-ring">
            날짜별 표 보기
          </summary>
          <div className="pt-3">
            <CountTable
              label="날짜별 표"
              head={['날짜(KST)', '종류']}
              lines={withEvents.map((line) => ({
                key: `${line.date}-${line.type}`,
                names: [line.date, CHART_TYPE_LABELS[line.type]],
                counts: line,
              }))}
            />
          </div>
        </details>
      ) : null}
    </Card>
  );
}

/** The counts take longer than the list, up to seconds for 90 days: the list below shows meanwhile. */
export function AuthEventChartsWaiting() {
  return (
    <Card id="auth-event-daily" title="날짜별 수">
      <p role="status" className="py-10 text-center text-body text-fg-description">
        집계하는 중입니다. 기간이 길면 몇 초 걸립니다.
      </p>
    </Card>
  );
}

export function AuthEventChartsUnread() {
  return (
    <Card id="auth-event-daily" title="날짜별 수">
      <Notice tone="warning" role="status">
        날짜별 수를 지금 읽지 못했습니다. 잠시 뒤 화면을 새로 고치세요.
      </Notice>
    </Card>
  );
}
