import { globalNoticeBannerResponseSchema } from '@repo/shared/notices';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';

export async function GET(request: NextRequest) {
  return forwardValidatedBffRequest({
    request,
    method: 'GET',
    path: '/api/notices/banner',
    operation: 'notice.banner',
    responseSchema: globalNoticeBannerResponseSchema,
  });
}
