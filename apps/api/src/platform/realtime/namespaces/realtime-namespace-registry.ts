export type RealtimeNamespaceBinding = Readonly<{
  namespace: string;
  /** Whether a synthetic account's ticket opens a socket in this namespace (default refused, D-RT15). */
  allowSyntheticAccount: boolean;
}>;

const bindingByGateway = new WeakMap<object, RealtimeNamespaceBinding>();

export function bindRealtimeNamespace(gateway: object, binding: RealtimeNamespaceBinding) {
  const existing = bindingByGateway.get(gateway);
  if (existing && existing.namespace !== binding.namespace) {
    throw new Error(`[realtime] gateway already registered for namespace ${existing.namespace}`);
  }
  if (existing && existing.allowSyntheticAccount !== binding.allowSyntheticAccount) {
    throw new Error(
      `[realtime] gateway for ${existing.namespace} registered with another synthetic account rule`,
    );
  }
  bindingByGateway.set(gateway, Object.freeze({ ...binding }));
}

function requireBinding(gateway: object): RealtimeNamespaceBinding {
  const binding = bindingByGateway.get(gateway);
  if (!binding) {
    throw new Error('[realtime] gateway is not registered with registerRealtimeNamespace');
  }
  return binding;
}

/** Namespace label for metrics; a gateway outside the registration API has none. */
export function realtimeNamespaceOf(gateway: object): string {
  return requireBinding(gateway).namespace;
}

/** Whether the namespace of the gateway admits synthetic accounts; a gateway outside the registration API throws. */
export function realtimeNamespaceAllowsSyntheticAccount(gateway: object): boolean {
  return requireBinding(gateway).allowSyntheticAccount;
}
