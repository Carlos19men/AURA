import { Test, type TestingModule } from '@nestjs/testing';
import { HealthStatus } from '../../common/constants/http.constants.js';
import { SyncacademiaService } from '../application/syncacademia.service.js';
import { SYNCACADEMIA_MODULE_NAME } from '../syncacademia.constants.js';
import { SyncacademiaModule } from '../syncacademia.module.js';
import { SyncacademiaController } from './syncacademia.controller.js';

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

  it('should load the controller and service when the module compiles', () => {
    expect(controller).toBeInstanceOf(SyncacademiaController);
    expect(moduleFixture.get(SyncacademiaService)).toBeInstanceOf(
      SyncacademiaService,
    );
  });

  it('should return an operational health response when queried', () => {
    expect(controller.getHealth()).toMatchObject({
      status: HealthStatus.OK,
      module: SYNCACADEMIA_MODULE_NAME,
    });
  });
});
