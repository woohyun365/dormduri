/**
 * A port that a lower context defines and a higher context implements. The defining module provides a subclass and
 * exports it as a public entry; the implementing module registers its implementation while Nest builds the providers.
 * RequiredPortsCheckModule stops the start when one is left without an implementation, so a call never finds it empty.
 */
export abstract class RequiredPort<T extends object> {
  private registered: T | undefined;

  register(implementation: T): void {
    if (this.registered) {
      throw new Error(`[${this.constructor.name}] an implementation is already registered`);
    }
    this.registered = implementation;
  }

  get isRegistered(): boolean {
    return this.registered !== undefined;
  }

  protected get implementation(): T {
    if (!this.registered) {
      throw new Error(`[${this.constructor.name}] no implementation is registered`);
    }
    return this.registered;
  }
}

/** The names of the ports among the given provider instances that have no implementation. */
export function listUnregisteredPorts(instances: readonly unknown[]): string[] {
  return [...new Set(instances)]
    .flatMap((instance) =>
      instance instanceof RequiredPort && !instance.isRegistered ? [instance.constructor.name] : [],
    )
    .sort();
}
