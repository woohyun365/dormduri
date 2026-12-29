import type { AuthSessionDevice } from '@repo/account-contract';
import type { Keep } from './pageMemory';

/**
 * What the tab keeps of the devices, for their page and the settings' count of them. A login ended elsewhere must not look
 * open (Owner 2026-12-26).
 */
export const devicesKeep: Keep<AuthSessionDevice[]> = { name: 'devices', dropOnFailure: true };
