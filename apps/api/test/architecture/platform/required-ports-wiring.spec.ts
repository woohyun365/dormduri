import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { RequiredPortsCheckModule } from '../../../src/platform/composition/required-ports-check.module.js';

describe('required ports wiring', () => {
  it('runs the check of required ports when the app starts', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule)).toContain(
      RequiredPortsCheckModule,
    );
  });
});
