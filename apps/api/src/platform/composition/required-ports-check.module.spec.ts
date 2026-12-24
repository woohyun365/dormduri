import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { RequiredPort } from './required-port.js';
import { RequiredPortsCheckModule } from './required-ports-check.module.js';

interface GreetingPort {
  greet(): string;
}

@Injectable()
class GreetingRegistry extends RequiredPort<GreetingPort> {}

@Module({ providers: [GreetingRegistry], exports: [GreetingRegistry] })
class PortModule {}

@Injectable()
class GreetingRegistration {
  constructor(registry: GreetingRegistry) {
    registry.register({ greet: () => 'hello' });
  }
}

@Module({ imports: [PortModule], providers: [GreetingRegistration] })
class ImplementationModule {}

async function start(...imports: Array<new () => object>) {
  const moduleRef = await Test.createTestingModule({
    imports: [...imports, RequiredPortsCheckModule],
  }).compile();
  try {
    await moduleRef.init();
  } finally {
    await moduleRef.close();
  }
}

describe('RequiredPortsCheckModule', () => {
  it('stops the start when a port has no implementation', async () => {
    await expect(start(PortModule)).rejects.toThrow(
      'no implementation is registered for: GreetingRegistry',
    );
  });

  it('starts once another module registers the implementation', async () => {
    await expect(start(PortModule, ImplementationModule)).resolves.toBeUndefined();
  });
});
