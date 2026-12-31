import { EmptyState } from '@/screens/ui/feedback';
import { TitleFocus } from '@/screens/ui/frame';

// Why a value cannot change now, in the place of the form that changes it. Known from the read it moves nothing; when it is
// what the pressed button came to, the form has left with the focus, so the title takes it and the words are read out.
export function Unchangeable({
  title,
  detail,
  pressed,
}: {
  title: string;
  detail: string;
  pressed: boolean;
}) {
  return (
    <>
      {pressed ? <TitleFocus /> : null}
      <EmptyState
        picture="lock"
        title={title}
        description={detail}
        role={pressed ? 'alert' : undefined}
      />
    </>
  );
}
