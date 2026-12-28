import { seasonExplain } from '../model/landingCopy';

// The season section's picture: a year of moons over their months, lit in the two season windows (1–2월,
// 7–8월) with the season's name under them (Owner 2026-12-29). No state chips (the main page may rename the
// states) and no match deadline (the main page shows its D-day). The moons and the months are drawn; each
// season's name says its months to assistive technology.

const { months, seasons } = seasonExplain;

/** The two months a season is open. */
const isOpen = (month: number) => month % 6 < 2;

export function SeasonYear() {
  return (
    <div className="grid grid-cols-12 gap-x-1 gap-y-3 md:gap-x-3 md:gap-y-4">
      {months.map((month, index) => (
        <span
          key={month}
          aria-hidden="true"
          className="flex flex-col items-center gap-2 md:gap-3.5"
        >
          <span
            className={`w-full max-w-6.5 season-moon md:max-w-14 ${isOpen(index) ? 'season-moon-lit' : ''}`}
          />
          {/* On a phone a cell is narrower than "12월", so only the months of a season are named. */}
          <span
            className={`text-label whitespace-nowrap tabular-nums md:text-body-sm ${
              isOpen(index) ? 'font-bold' : 'invisible text-fg-muted md:visible'
            }`}
          >
            {month}
          </span>
        </span>
      ))}
      {seasons.map((season, index) => (
        <p
          key={season.name}
          className={`col-span-2 text-body-sm font-bold whitespace-nowrap md:text-center md:text-title-3 ${
            index === 0 ? 'col-start-1' : 'col-start-7'
          }`}
        >
          {season.name}
          <span className="sr-only">{`, ${season.months}`}</span>
        </p>
      ))}
    </div>
  );
}
