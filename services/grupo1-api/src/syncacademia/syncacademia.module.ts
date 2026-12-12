import { Module } from '@nestjs/common';
import { SyncacademiaController } from './syncacademia.controller.js';
import { SyncacademiaService } from './syncacademia.service.js';

@Module({
  controllers: [SyncacademiaController],
  providers: [SyncacademiaService],
  exports: [SyncacademiaService],
})
export class SyncacademiaModule {}
