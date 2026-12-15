const namespaceByGateway = new WeakMap<object, string>();

export function bindRealtimeNamespace(gateway: object, namespace: string) {
  const existing = namespaceByGateway.get(gateway);
  if (existing && existing !== namespace) {
    throw new Error(`[realtime] gateway already registered for namespace ${existing}`);
  }
  namespaceByGateway.set(gateway, namespace);
}

/** Namespace label for metrics; a gateway outside the registration API has none. */
export function realtimeNamespaceOf(gateway: object): string {
  const namespace = namespaceByGateway.get(gateway);
  if (!namespace) {
    throw new Error('[realtime] gateway is not registered with registerRealtimeNamespace');
  }
  return namespace;
}
