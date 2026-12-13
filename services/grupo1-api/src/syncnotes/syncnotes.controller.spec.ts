import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesModule } from './syncnotes.module.js';
import { SyncnotesService } from './syncnotes.service.js';

describe('SyncnotesModule', () => {
  let moduleFixture: TestingModule;
  let controller: SyncnotesController;

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();

    controller = moduleFixture.get(SyncnotesController);
  });

  afterEach(async () => {
    await moduleFixture.close();
  });

  it('loads the controller and service', () => {
    expect(controller).toBeInstanceOf(SyncnotesController);
    expect(moduleFixture.get(SyncnotesService)).toBeInstanceOf(
      SyncnotesService,
    );
  });

  it('returns an operational health response', () => {
    expect(controller.getHealth()).toMatchObject({
      status: 'ok',
      module: 'syncnotes',
    });
  });

  it('documents 413, 415, 422 responses and required import metadata in Swagger', async () => {
    const app = moduleFixture.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    const importOp =
      document.paths['/api/v1/syncnotes/materials/import']?.post;
    const importSchema = document.components?.schemas?.ImportMaterialDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;

    expect(importOp?.responses).toHaveProperty('202');
    expect(importOp?.responses).toHaveProperty('403');
    expect(importOp?.responses).toHaveProperty('413');
    expect(importOp?.responses).toHaveProperty('415');
    expect(importOp?.responses).toHaveProperty('422');
    expect(importSchema?.required).toEqual(
      expect.arrayContaining([
        'documentId',
        'ownerId',
        'subjectId',
        'periodId',
        'purpose',
        'fileName',
        'fileSize',
      ]),
    );
    expect(importSchema?.properties).toHaveProperty('fileName');
    expect(importSchema?.properties).toHaveProperty('fileSize');
    expect(importSchema?.properties).toHaveProperty('mediaType');
    expect(importSchema?.properties).toHaveProperty('extension');

    await app.close();
  });
});
