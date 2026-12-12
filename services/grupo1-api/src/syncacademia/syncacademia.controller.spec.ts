import { Test, TestingModule } from '@nestjs/testing';
import { SyncacademiaController } from './syncacademia.controller.js';
import { SyncacademiaModule } from './syncacademia.module.js';
import { SyncacademiaService } from './syncacademia.service.js';

describe('SyncacademiaModule', () => {
  let moduleFixture: TestingModule;
  let controller: SyncacademiaController;

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    }).compile();

    controller = moduleFixture.get(SyncacademiaController);
  });

  afterEach(async () => {
    await moduleFixture.close();
  });

  it('loads the controller and service', () => {
    expect(controller).toBeInstanceOf(SyncacademiaController);
    expect(moduleFixture.get(SyncacademiaService)).toBeInstanceOf(
      SyncacademiaService,
    );
  });

  it('returns an operational health response', () => {
    expect(controller.getHealth()).toMatchObject({
      status: 'ok',
      module: 'syncacademia',
    });
  });
});
