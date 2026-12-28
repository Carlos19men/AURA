import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { IntakeWorker } from './refcheck/intake/worker.js';
import { configureHttp, HTTP_OPTIONS } from './shared/shared.module.js';
import { type AppConfig, loadConfig } from './shared/config.js';

function configOrExit(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const config = configOrExit();
const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), HTTP_OPTIONS);
configureHttp(app);
app.enableShutdownHooks();
await app.listen(config.port, config.host);
app.get(IntakeWorker).start();
