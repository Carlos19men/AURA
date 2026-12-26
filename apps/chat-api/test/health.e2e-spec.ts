import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HEALTH_ROUTE, HEALTH_STATUS_OK } from '../src/health/health.constants.js';

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should return 200 with ok status when GET /health is requested', async () => {
    const response = await request(app.getHttpServer()).get(`/${HEALTH_ROUTE}`);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual({ status: HEALTH_STATUS_OK });
  });
});
