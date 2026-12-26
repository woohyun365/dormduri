import { test as setup } from '@playwright/test';
import { seedOperators } from '../support/ops-operators';

// Without retries: a second run would register the same addresses again, which are unique.
setup.describe.configure({ retries: 0 });

setup('makes one operator for each backoffice role', async () => {
  await seedOperators();
});
