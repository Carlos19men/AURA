import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { Access } from '../shared/access.js';
import { SharedModule } from '../shared/shared.module.js';
import { SyncAcademia } from './academic-reader.js';
import { Boomerang } from './boomerang-reader.js';
import { ChangeTracker } from './syncacademia.js';
import { PlansController } from './plans.controller.js';
import { StudyPlanner } from './planner.js';

@Module({
  imports: [SharedModule],
  controllers: [PlansController],
  providers: [StudyPlanner, SyncAcademia, Boomerang, ChangeTracker],
  exports: [StudyPlanner],
})
export class ChronoStudyModule implements OnModuleDestroy {
  private readonly unsubscribe: () => void;
  constructor(@Inject(Access) access: Access, @Inject(ChangeTracker) tracker: ChangeTracker) {
    this.unsubscribe = access.onRevocation((ownerId) => tracker.forget(ownerId));
  }

  onModuleDestroy() {
    this.unsubscribe();
  }
}
