import { badRequestError } from '../../platform/http/api-error.js';

export const accountsErrors = {
  invalidPatch(message: string, field: string) {
    return badRequestError('INVALID_USER_PATCH', message, {
      fieldErrors: {
        [field]: [message],
      },
    });
  },
};
