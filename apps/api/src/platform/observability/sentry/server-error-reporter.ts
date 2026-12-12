export type ServerErrorReporter = (exception: unknown, request: unknown) => void;

let reporter: ServerErrorReporter | undefined;

/** `instrument.ts` connects Sentry here. Without a DSN nothing does, and the API never loads the SDK. */
export function setServerErrorReporter(next: ServerErrorReporter | undefined): void {
  reporter = next;
}

/** Reports an error that the API answered with a 5xx status. */
export function reportServerError(exception: unknown, request: unknown): void {
  reporter?.(exception, request);
}
