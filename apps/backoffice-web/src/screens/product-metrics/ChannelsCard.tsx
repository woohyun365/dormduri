import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { ShareBar } from '@/ui/chart/ShareBar';
import { TableRegion, TD, TH } from '@/ui/table';
import { CountLine, EmptyPlot, NUMBER_CELL } from './MetricParts';
import { CHANNEL_NAMES, count, NO_COUNTED_DAY, signupRate, stayedText } from './metric-text';
import { nothingCounted } from './metric-tiles';
import { EveryCampus } from './StepsCard';

type Channel = ProductMetricsResponse['channels'][number];

/** The most visits first. The two that name no channel come last, however many they are. */
export function sortChannels(channels: readonly Channel[]): readonly Channel[] {
  const place = ({ channel }: Channel) => ['OTHER', 'UNKNOWN'].indexOf(channel);
  return channels.toSorted(
    (left, right) => place(left) - place(right) || right.visited - left.visited,
  );
}

export function ChannelsCard({ report }: { readonly report: ProductMetricsResponse }) {
  const channels = sortChannels(report.channels);
  const mostVisits = Math.max(0, ...channels.map(({ visited }) => visited));
  const mostSignups = Math.max(0, ...channels.map(({ signedUp }) => signedUp));
  return (
    <Card id="channels" title="들어온 경로" flush action={<EveryCampus report={report} />}>
      {channels.length ? (
        <>
          <ul className="divide-y divide-stroke-row border-t border-stroke-subtle md:hidden">
            {channels.map((channel) => (
              <li key={channel.channel} className="flex flex-col gap-2 px-card py-4">
                <p className="text-body font-semibold text-fg-neutral">
                  {CHANNEL_NAMES[channel.channel]}
                </p>
                <CountLine name="방문" value={count(channel.visited, '번')}>
                  <ShareBar value={channel.visited} most={mostVisits} />
                </CountLine>
                <CountLine name="가입" value={count(channel.signedUp, '명')}>
                  <ShareBar value={channel.signedUp} most={mostSignups} />
                </CountLine>
                <p className="flex flex-wrap gap-x-3 text-label text-fg-description tabular-nums">
                  <span>가입 비율 {signupRate(channel)}</span>
                  <span>4주 뒤 {stayedText(channel.stayedAfterFourWeeks)}</span>
                </p>
              </li>
            ))}
          </ul>
          <div className="max-md:hidden">
            <TableRegion label="경로별 방문과 가입">
              <table className="w-full border-t border-stroke-subtle">
                <thead>
                  <tr>
                    <th scope="col" className={TH}>
                      경로
                    </th>
                    <th scope="col" colSpan={2} className={`${TH} w-1/3`}>
                      방문
                    </th>
                    <th scope="col" colSpan={2} className={`${TH} w-1/4`}>
                      가입
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      가입 비율
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      4주 뒤 남은 회원
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stroke-row">
                  {channels.map((channel) => (
                    <tr key={channel.channel}>
                      <th scope="row" className={`${TD} text-left font-normal whitespace-nowrap`}>
                        {CHANNEL_NAMES[channel.channel]}
                      </th>
                      <td className={`${TD} w-1/4 min-w-32`}>
                        <ShareBar value={channel.visited} most={mostVisits} />
                      </td>
                      <td className={NUMBER_CELL}>{count(channel.visited, '번')}</td>
                      <td className={`${TD} w-1/6 min-w-24`}>
                        <ShareBar value={channel.signedUp} most={mostSignups} />
                      </td>
                      <td className={NUMBER_CELL}>{count(channel.signedUp, '명')}</td>
                      <td className={NUMBER_CELL}>{signupRate(channel)}</td>
                      <td className={NUMBER_CELL}>{stayedText(channel.stayedAfterFourWeeks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </div>
        </>
      ) : (
        <div className="flex flex-col px-card pb-card">
          <EmptyPlot>{nothingCounted(report) ? NO_COUNTED_DAY : '아직 방문이 없습니다.'}</EmptyPlot>
        </div>
      )}
    </Card>
  );
}
