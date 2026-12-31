import type {
  RoommateSearchAvailabilityNotice,
  RoommateSearchSummary,
} from '@repo/shared/roommate-search/contract';
import { isParticipantRegistered } from '../../season-participants/policies/index.js';
import type { VisibleProfileViewerContext } from '../../public-profiles/contracts/profile-public-target-reader.port.js';

export function buildRoommateSearchAvailabilityNotices(input: {
  viewerContext: VisibleProfileViewerContext;
  summaries: RoommateSearchSummary[];
  matchedTargetsExcluded: boolean;
  filterResultEmpty: boolean;
}): RoommateSearchAvailabilityNotice[] {
  const notices = new Map<string, RoommateSearchAvailabilityNotice>();
  const add = (notice: RoommateSearchAvailabilityNotice) => notices.set(notice.code, notice);

  if (input.matchedTargetsExcluded) {
    add({
      code: 'MATCHED_TARGETS_EXCLUDED',
      severity: 'INFO',
    });
  }

  if (input.summaries.some((item) => item.actions.canBookmark || item.actions.canRequestMatch)) {
    add({
      code: 'DISCOVERY_ACTIONABLE_ONLY',
      severity: 'INFO',
    });
  }

  if (
    !isParticipantRegistered(input.viewerContext.viewerParticipant) ||
    !input.viewerContext.viewerHasOperatedAssignedDormitory
  ) {
    add({
      code: 'SCOPE_RESTRICTED_BY_VIEWER_STATE',
      severity: 'INFO',
    });
  }

  if (input.viewerContext.serviceState.seasonState === 'SEASON_POST_MATCH') {
    add({
      code: 'POST_MATCH_ACTION_CLOSED',
      severity: 'INFO',
    });
  }

  if (input.summaries.some((item) => !item.exposure.canViewFull)) {
    add({
      code: 'DETAIL_UNAVAILABLE_BY_POLICY',
      severity: 'INFO',
    });
  }

  if (input.filterResultEmpty) {
    add({
      code: 'FILTER_RESULT_EMPTY',
      severity: 'INFO',
    });
  }

  return [...notices.values()];
}
