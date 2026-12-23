import type { ReactNode } from 'react';
import { HomeNoticeSurface } from './HomeNoticeSurface';
import { SupportCenterEntry } from './SupportCenterEntry';

export type HomeOperationsSurfaces = Readonly<{
  notice: ReactNode;
  assistance: ReactNode;
}>;

export function HomeOperationsSurface({
  children,
}: {
  children?: (surfaces: HomeOperationsSurfaces) => ReactNode;
}) {
  const notice = <HomeNoticeSurface />;
  const assistance = <SupportCenterEntry />;

  return children ? (
    children({ notice, assistance })
  ) : (
    <div className="space-y-3">
      {notice}
      {assistance}
    </div>
  );
}
