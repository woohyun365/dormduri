import { Injectable } from '@nestjs/common';
import { RequiredPort } from '#platform/composition/required-port.js';
import type { TimeSpan } from '#user/members/activity/member-activity.query.js';

/** Reports members sent in a span. A check account is not a member. */
export interface ReceivedReportSource {
  countReceivedReports(span: TimeSpan): Promise<number>;
}

@Injectable()
export class ReceivedReportSourceRegistry
  extends RequiredPort<ReceivedReportSource>
  implements ReceivedReportSource
{
  countReceivedReports(span: TimeSpan) {
    return this.implementation.countReceivedReports(span);
  }
}

/** Blocks members made in a span. A block carried over to a rejoined account is not one its owner made. */
export interface NewBlockSource {
  countNewBlocks(span: TimeSpan): Promise<number>;
}

@Injectable()
export class NewBlockSourceRegistry extends RequiredPort<NewBlockSource> implements NewBlockSource {
  countNewBlocks(span: TimeSpan) {
    return this.implementation.countNewBlocks(span);
  }
}

export interface SeasonCohort {
  readonly seasonId: string;
  /** Korean day the matching starts on. */
  readonly matchingStartsOn: string;
  /** Members who registered in the asked span, withdrawn or deregistered since or not. */
  readonly memberIds: readonly string[];
}

export interface SeasonCohortWeek {
  readonly firstDay: string;
  readonly lastDay: string;
  /** From the day the service may count until the end of the week. A registration before it is not counted. */
  readonly registered: TimeSpan;
}

export interface SeasonCohortSource {
  /** The seasons whose matching has started by the last day of the week and whose last day is not before its first. */
  findSeasonCohorts(week: SeasonCohortWeek): Promise<readonly SeasonCohort[]>;
}

@Injectable()
export class SeasonCohortSourceRegistry
  extends RequiredPort<SeasonCohortSource>
  implements SeasonCohortSource
{
  findSeasonCohorts(week: SeasonCohortWeek) {
    return this.implementation.findSeasonCohorts(week);
  }
}
