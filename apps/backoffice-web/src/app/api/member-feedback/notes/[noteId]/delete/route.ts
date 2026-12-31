import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ noteId }) => `/member-feedback/notes/${noteId}/delete`,
  params: ['noteId'],
  access: 'session',
  body: null,
  response: null,
});
