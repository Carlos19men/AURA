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
});
