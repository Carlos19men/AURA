import { type DynamicModule, Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { BoomerangModule } from './boomerang/boomerang.module.js';
import { RefCheckModule } from './refcheck/refcheck.module.js';
import type { AppConfig } from './shared/config.js';
import { SharedModule } from './shared/shared.module.js';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        SharedModule.register(config),
        BoomerangModule,
        RefCheckModule,
        RouterModule.register([
          { path: 'api/v1/boomerang', module: BoomerangModule },
          { path: 'api/v1/refcheck', module: RefCheckModule },
        ]),
      ],
    };
  }
}
