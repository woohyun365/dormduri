import type { MemberFeedbackNotesResponse, MemberFeedbackResponse } from '@repo/shared/backoffice';
import { EmptyState } from '@/ui/EmptyState';
import { PageHeader } from '@/ui/PageHeader';
import { FeedbackQuestion } from './FeedbackQuestion';

/**
 * 회원 의견: what members answered, as counts per ended period, and what they wrote, which only the owner is given
 * (operator-access.md OA-R9).
 */
export function MemberFeedbackScreen({
  feedback,
  notes = null,
}: {
  readonly feedback: MemberFeedbackResponse;
  readonly notes?: MemberFeedbackNotesResponse | null;
}) {
  return (
    <>
      <PageHeader title="회원 의견" />
      {feedback.surveys.length ? (
        feedback.surveys.map((question) => (
          <FeedbackQuestion
            key={`${question.survey}.${question.question}`}
            question={question}
            notes={notes?.periods ?? null}
          />
        ))
      ) : (
        <EmptyState icon="chart" title="받은 의견이 없습니다." />
      )}
    </>
  );
}
