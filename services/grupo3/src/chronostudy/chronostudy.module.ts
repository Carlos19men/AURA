import { Module } from '@nestjs/common';
import { SharedModule } from '../shared/shared.module.js';
import { PlansController } from './plans.controller.js';
import { StudyPlanner } from './planner.js';

@Module({
  imports: [SharedModule],
  controllers: [PlansController],
  providers: [StudyPlanner],
  exports: [StudyPlanner],
})
export class ChronoStudyModule {}
