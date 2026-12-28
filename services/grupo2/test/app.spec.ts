import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { BoomerangModule } from '../src/boomerang/boomerang.module.js';
import { RefCheckModule } from '../src/refcheck/refcheck.module.js';
import { loadConfig } from '../src/shared/config.js';

describe('grupo2-api', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeEach(async () => {
    app = await NestFactory.create(AppModule.register(loadConfig({ GRUPO2_MODE: 'local' })), { logger: false });
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterEach(() => app.close());

  it('resolves both business modules in one process', () => {
    expect(app.get(BoomerangModule)).toBeInstanceOf(BoomerangModule);
    expect(app.get(RefCheckModule)).toBeInstanceOf(RefCheckModule);
  });

  it('answers the liveness check outside the business prefixes', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('stops accepting connections after closing', async () => {
    await app.close();
    await expect(fetch(`${baseUrl}/health`)).rejects.toThrow();
  });
});
