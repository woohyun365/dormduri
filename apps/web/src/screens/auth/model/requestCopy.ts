// Words every auth flow (login, signup, password reset) says the same way: a request that did not reach the server, a
// short wait the service asks for, and the time left of a wait or a code.
export const requestCopy = {
  network: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  retryLater: '잠시 후 다시 시도해 주세요.',
  remaining: '남은 시간',
} as const;
