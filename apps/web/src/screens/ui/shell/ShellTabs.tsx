import type { Route } from 'next';
import Link from 'next/link';
import { BearFace } from '../bear';
import type { BearName } from '../model/bears';
import { shellCopy, shellTabs, type ShellTab } from '../model/shellCopy';
import { MOST, shownCount } from '../nav/BarIcon';
import { FindIcon, HomeFilledIcon, HomeIcon, MatchesIcon, TalksIcon } from './ShellIcons';

/** Where each tab leads: the routes are the app's, so whoever draws the shell names them. */
export type ShellPaths = Readonly<Record<ShellTab, Route>>;

export type ShellTabsProps = {
  /** The tab the page belongs to. */
  current: ShellTab;
  paths: ShellPaths;
  /** The member's own bear, which stands for the profile. */
  bear: BearName;
  /** How many talks have words the member has not read. */
  waitingTalks?: number;
  /** How many requests to live together wait for the member's answer. */
  waitingMatches?: number;
};

// The tabs of the service (Owner 2027-01-01, 2027-01-02) on one floating surface. `dock` is that of a phone and a
// tablet: each name under its icon, at the foot of the screen. `top` is that of a wide window: each name beside its icon, in
// the middle of the bar. Both are drawn and the width shows one (`tabs-on-top`), so the page needs no second draw.
export function ShellTabs({
  place,
  current,
  paths,
  bear,
  waitingTalks = 0,
  waitingMatches = 0,
}: ShellTabsProps & { place: 'dock' | 'top' }) {
  const dock = place === 'dock';
  const waiting = { talks: waitingTalks, matches: waitingMatches };
  return (
    <nav aria-label={shellCopy.tabsName}>
      <ul
        className={`flex rounded-full floating-surface ${dock ? 'min-h-16 px-2' : 'h-14 gap-0.5 px-2.5'}`}
      >
        {shellTabs.map((tab) => {
          const here = tab === current;
          const waits = tab === 'talks' || tab === 'matches' ? tab : null;
          const count = waits ? waiting[waits] : 0;
          return (
            <li key={tab} className={`flex ${dock ? 'min-w-0 flex-1' : ''}`}>
              <Link
                href={paths[tab]}
                aria-current={here ? 'page' : undefined}
                className={`relative flex items-center justify-center rounded-full focus-visible:focus-ring-inset ${
                  dock ? 'min-w-0 flex-1 flex-col gap-px tab-name' : 'gap-2 px-4.5 text-body'
                } ${here ? 'font-bold text-fg-brand' : `font-semibold hover:text-fg-neutral ${dock ? 'text-fg-neutral' : 'text-fg-quiet'}`}`}
              >
                <TabIcon tab={tab} here={here} bear={bear} />
                <span>{shellCopy.tabs[tab]}</span>
                {waits && count > 0 ? (
                  <>
                    <span className="sr-only">, {shellCopy.waiting[waits](count)}</span>
                    <span
                      aria-hidden="true"
                      className={`shell-count ${dock ? `absolute left-1/2 ${count > MOST ? 'top-1.25 ml-2' : 'top-1.75 ml-1.25'}` : ''}`}
                    >
                      {shownCount(count)}
                    </span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const icons = { find: FindIcon, talks: TalksIcon, matches: MatchesIcon };

function TabIcon({ tab, here, bear }: { tab: ShellTab; here: boolean; bear: BearName }) {
  if (tab === 'profile') {
    return <BearFace bear={bear} className={`size-6.5 ${here ? 'bear-face-here' : ''}`} />;
  }
  const Icon = tab === 'home' ? (here ? HomeFilledIcon : HomeIcon) : icons[tab];
  return <Icon className="size-6.5 shrink-0" />;
}
