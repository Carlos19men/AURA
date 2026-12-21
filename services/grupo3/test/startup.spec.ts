import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ChronoStudyModule } from '../src/chronostudy/chronostudy.module.js';
import { VeritasModule } from '../src/veritas/veritas.module.js';

it('boots both modules on a local HTTP server without exposing private operations', async () => {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  try {
    await app.init();
    expect(app.get(ChronoStudyModule)).toBeInstanceOf(ChronoStudyModule);
    expect(app.get(VeritasModule)).toBeInstanceOf(VeritasModule);
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
    await request(app.getHttpServer()).post('/api/v1/chronostudy/planes').expect(401);
    await request(app.getHttpServer()).post('/api/v1/veritas/auditorias').expect(401);
  } finally {
    await app.close();
  }
});
