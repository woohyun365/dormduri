import { Injectable, Logger, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { listUnregisteredPorts } from './required-port.js';

@Injectable()
class RequiredPortsCheck implements OnApplicationBootstrap {
  private readonly logger = new Logger('RequiredPorts');

  constructor(private readonly discovery: DiscoveryService) {}

  onApplicationBootstrap() {
    const missing = listUnregisteredPorts(
      this.discovery.getProviders().map((provider): unknown => provider.instance),
    );
    if (missing.length === 0) return;
    const message = `no implementation is registered for: ${missing.join(', ')}`;
    // The bootstrap error log keeps no error message, so the port names are logged here.
    this.logger.error(message);
    throw new Error(`[RequiredPorts] ${message}`);
  }
}

/** Stops the start of an app that loads a required port but no module that implements it. */
@Module({ imports: [DiscoveryModule], providers: [RequiredPortsCheck] })
export class RequiredPortsCheckModule {}
