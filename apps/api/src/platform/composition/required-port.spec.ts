import { describe, expect, it } from 'vitest';
import { listUnregisteredPorts, RequiredPort } from './required-port.js';

interface GreetingPort {
  greet(): string;
}

class GreetingRegistry extends RequiredPort<GreetingPort> implements GreetingPort {
  greet() {
    return this.implementation.greet();
  }
}

class OtherRegistry extends RequiredPort<GreetingPort> {}

describe('RequiredPort', () => {
  it('hands a call to the registered implementation and refuses a second one', () => {
    const registry = new GreetingRegistry();
    registry.register({ greet: () => 'hello' });

    expect(registry.greet()).toBe('hello');
    expect(() => registry.register({ greet: () => 'again' })).toThrow(
      '[GreetingRegistry] an implementation is already registered',
    );
  });

  it('fails a call while nothing is registered', () => {
    expect(() => new GreetingRegistry().greet()).toThrow(
      '[GreetingRegistry] no implementation is registered',
    );
  });

  it('names every port without an implementation and ignores other providers', () => {
    const registered = new GreetingRegistry();
    registered.register({ greet: () => 'hello' });

    expect(listUnregisteredPorts([registered, {}, undefined, null])).toEqual([]);
    const missing = new GreetingRegistry();
    expect(listUnregisteredPorts([new OtherRegistry(), registered, missing, missing])).toEqual([
      'GreetingRegistry',
      'OtherRegistry',
    ]);
  });
});
