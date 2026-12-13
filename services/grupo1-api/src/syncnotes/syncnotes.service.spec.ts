import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from './prisma.service.js';
import { SyncnotesService } from './syncnotes.service.js';

describe('SyncnotesService', () => {
  let service: SyncnotesService;
  const originalServiceName = process.env.SYNCNOTES_SERVICE_NAME;

  beforeEach(async () => {
    delete process.env.SYNCNOTES_SERVICE_NAME;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [SyncnotesService, PrismaService],
    }).compile();

    service = moduleFixture.get(SyncnotesService);
  });

  afterEach(() => {
    if (originalServiceName === undefined) {
      delete process.env.SYNCNOTES_SERVICE_NAME;
    } else {
      process.env.SYNCNOTES_SERVICE_NAME = originalServiceName;
    }
  });

  it('returns the default operational health payload', () => {
    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'g1.syncnotes',
      module: 'syncnotes',
    });
  });

  it('uses SYNCNOTES_SERVICE_NAME when configured', () => {
    process.env.SYNCNOTES_SERVICE_NAME = 'custom.syncnotes';

    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'custom.syncnotes',
      module: 'syncnotes',
    });
  });
});
