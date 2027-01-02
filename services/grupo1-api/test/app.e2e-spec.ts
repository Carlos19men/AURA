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
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'PlatformToken',
        },
        'platformBearer',
      )
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    await app.init();
  });

  it('should return Hello World! when requesting GET /', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('should return ok status when requesting GET /api/v1/syncacademia', () => {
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

  it('should include SyncAcademia route and schedule import contract when requesting /docs-json', () => {
    return request(app.getHttpServer())
      .get('/docs-json')
      .expect(200)
      .expect((response) => {
        expect(response.body.paths['/api/v1/syncacademia']).toBeDefined();
        const scheduleImportOp =
          response.body.paths['/api/v1/syncacademia/importaciones/horario']
            ?.post;
        expect(scheduleImportOp).toBeDefined();
        expect(scheduleImportOp.requestBody?.required).toBe(true);
        expect(scheduleImportOp.responses?.['202']).toBeDefined();
        expect(scheduleImportOp.responses?.['400']).toBeDefined();
        expect(scheduleImportOp.responses?.['401']).toBeDefined();
        expect(scheduleImportOp.responses?.['403']).toBeDefined();
        expect(scheduleImportOp.responses?.['404']).toBeDefined();
        expect(scheduleImportOp.responses?.['415']).toBeDefined();
        expect(scheduleImportOp.responses?.['422']).toBeDefined();
        expect(scheduleImportOp.security).toEqual([{ platformBearer: [] }]);

        const draftOp =
          response.body.paths['/api/v1/syncacademia/importaciones/{importId}']
            ?.get;
        expect(draftOp).toBeDefined();
        expect(draftOp.operationId).toBe('syncacademia_consultar_extraccion');
        expect(draftOp.security).toEqual([{ platformBearer: [] }]);
        for (const status of ['200', '400', '401', '403', '404', '409', '422']) {
          expect(draftOp.responses?.[status]).toBeDefined();
        }

        const confirmOp =
          response.body.paths[
            '/api/v1/syncacademia/importaciones/{importId}/confirmacion'
          ]?.post;
        expect(confirmOp).toBeDefined();
        expect(confirmOp.operationId).toBe('syncacademia_confirmar_horario');
        expect(confirmOp.requestBody?.required).toBe(true);
        expect(confirmOp.security).toEqual([{ platformBearer: [] }]);
        const requiredHeaders = (confirmOp.parameters ?? [])
          .filter(
            (param: { in?: string; required?: boolean }) =>
              param.in === 'header' && param.required === true,
          )
          .map((param: { name: string }) => param.name);
        expect(requiredHeaders).toEqual(
          expect.arrayContaining(['Idempotency-Key', 'X-Confirmation-Id']),
        );
        for (const status of ['200', '400', '401', '403', '404', '409', '422']) {
          expect(confirmOp.responses?.[status]).toBeDefined();
        }
      });
  });

  it('should return ok status when requesting GET /api/v1/syncnotes', () => {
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

  it('should include the SyncNotes route when requesting /docs-json', () => {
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
