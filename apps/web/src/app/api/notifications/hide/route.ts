import { hideNotificationsResponseSchema } from '@repo/notifications-contract';
import type { NextRequest } from 'next/server';
import { forwardBffRequest } from '@/app/api/_bff/forward';

export async function POST(request: NextRequest) {
  return forwardBffRequest({
    request,
    operation: 'notification.hide',
    method: 'POST',
    path: '/api/notifications/hide',
    authenticated: true,
    bodyMode: 'json',
    responseSchema: hideNotificationsResponseSchema,
  });
}
