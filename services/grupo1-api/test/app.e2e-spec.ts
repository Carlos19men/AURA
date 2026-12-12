import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion(process.env.API_VERSION ?? '0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/api/v1/syncacademia (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/syncacademia')
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({
          status: 'ok',
          module: 'syncacademia',
        });
      });
  });

  it('/docs-json includes the SyncAcademia route', () => {
    return request(app.getHttpServer())
      .get('/docs-json')
      .expect(200)
      .expect((response) => {
        expect(response.body.paths['/api/v1/syncacademia']).toBeDefined();
      });
  });

  it('/api/v1/syncnotes (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/syncnotes')
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({
          status: 'ok',
          module: 'syncnotes',
        });
      });
  });

  it('/docs-json includes the SyncNotes route', () => {
    return request(app.getHttpServer())
      .get('/docs-json')
      .expect(200)
      .expect((response) => {
        expect(response.body.paths['/api/v1/syncnotes']).toBeDefined();
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
