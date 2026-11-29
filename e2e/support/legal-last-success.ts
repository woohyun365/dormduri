import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The user Web of this run writes the API's published legal responses here as its last success (legal.spec.ts reads
// them back). The directory exists before the Web starts, as the Web image makes it on the user host.
export const E2E_LEGAL_LAST_SUCCESS_DIR = join(tmpdir(), 'dormduri-e2e-web-legal');
