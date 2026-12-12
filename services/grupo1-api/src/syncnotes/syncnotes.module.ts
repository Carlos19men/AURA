import { Module } from '@nestjs/common';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesService } from './syncnotes.service.js';
import { PrismaService } from './prisma.service.js';

@Module({
  controllers: [SyncnotesController],
  providers: [SyncnotesService, PrismaService],
  exports: [SyncnotesService, PrismaService],
})
export class SyncnotesModule {}
