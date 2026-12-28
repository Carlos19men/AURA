import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from './config.js';
import { HealthController } from './health.controller.js';

@Global()
@Module({ controllers: [HealthController] })
export class SharedModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: SharedModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
