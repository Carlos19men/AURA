import { Module } from '@nestjs/common';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesService } from './syncnotes.service.js';
import { PrismaService } from './prisma.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './import-worker.service.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from './pdf-extraction.types.js';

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
    {
      provide: SYNCNOTES_PDF_DOCUMENT_READER,
      useValue: undefined,
    },
    PdfExtractionService,
  ],
  exports: [
    SyncnotesService,
    PrismaService,
    SyncnotesImportWorker,
    PdfExtractionService,
  ],
})
export class SyncnotesModule {}
