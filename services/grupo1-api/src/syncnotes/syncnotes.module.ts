import { Module } from '@nestjs/common';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesService } from './syncnotes.service.js';
import { PrismaService } from './prisma.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './import-worker.service.js';

@Module({
  controllers: [SyncnotesController],
  providers: [
    SyncnotesService,
    PrismaService,
    {
      provide: SYNCNOTES_IMPORT_JOB_EXECUTOR,
      useValue: { execute: defaultExecuteImportJob },
    },
    SyncnotesImportWorker,
  ],
  exports: [SyncnotesService, PrismaService, SyncnotesImportWorker],
})
export class SyncnotesModule {}
