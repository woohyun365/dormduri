import { Injectable } from '@nestjs/common';

/** Lets the owner of an instance-wide state refuse a scrape, so another instance behind the same target answers it. */
@Injectable()
export class MetricsScrapeGate {
  private readonly refusals: (() => boolean)[] = [];

  refuseWhile(refuses: () => boolean): void {
    this.refusals.push(refuses);
  }

  refuses(): boolean {
    return this.refusals.some((refuses) => refuses());
  }
}
