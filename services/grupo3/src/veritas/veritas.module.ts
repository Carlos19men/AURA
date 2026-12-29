import { Module } from '@nestjs/common';
import { SharedModule } from '../shared/shared.module.js';
import { Documents, METADATA } from './documents.js';
import { ReviewQueue } from './queue.js';
import { RefCheck } from './refcheck.js';
import { VeritasReview } from './review.js';
import { VeritasController } from './veritas.controller.js';

@Module({
  imports: [SharedModule],
  controllers: [VeritasController],
  providers: [VeritasReview, Documents, RefCheck, ReviewQueue, { provide: METADATA, useValue: fetch }],
  exports: [VeritasReview],
})
export class VeritasModule {}
