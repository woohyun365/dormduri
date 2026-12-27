/**
 * Lets at most `limit` sends start in any `windowMs`. The provider refuses mail over its rate for the account, and the
 * scheduled ticks alone do not keep one: a late tick and the one after it can both fall into one second.
 */
export class SendStartWindow {
  private readonly starts: number[] = [];
  private line: Promise<void> = Promise.resolve();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Resolves when the caller may start its send; callers go in the order they asked. */
  take(): Promise<void> {
    this.line = this.line.then(() => this.next());
    return this.line;
  }

  private async next(): Promise<void> {
    if (this.starts.length === this.limit) {
      const opensAt = this.starts[0]! + this.windowMs;
      // A timer may fire a little early, so the clock decides.
      for (let wait = opensAt - performance.now(); wait > 0; wait = opensAt - performance.now()) {
        await new Promise((resolve) => setTimeout(resolve, Math.ceil(wait)));
      }
      this.starts.shift();
    }
    this.starts.push(performance.now());
  }
}
