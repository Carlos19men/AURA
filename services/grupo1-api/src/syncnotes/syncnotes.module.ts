import { Module } from '@nestjs/common';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesService } from './syncnotes.service.js';

@Module({
  controllers: [SyncnotesController],
  providers: [SyncnotesService],
  exports: [SyncnotesService],
})
export class SyncnotesModule {}
