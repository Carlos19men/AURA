import { Module } from '@nestjs/common';
import { CLOCK, type Clock } from '../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../shared/config.js';
import { ACADEMIC_CATALOG, LocalAcademicCatalog } from './academic-catalog.js';
import { availabilityReader } from './availability/adapters.js';
import { AvailabilityController } from './availability/availability.controller.js';
import { AvailabilityReader } from './availability/reader.js';
import { CALENDAR_CONNECTIONS, LocalCalendarConnections, noCalendarConnections } from './calendar.js';
import { Profiles } from './profiles/profiles.js';
import { ProfilesController } from './profiles/profiles.controller.js';
import { Topics } from './topics/topics.js';
import { TopicsController } from './topics/topics.controller.js';

@Module({
  controllers: [ProfilesController, TopicsController, AvailabilityController],
  providers: [
    { provide: ACADEMIC_CATALOG, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.mode === 'local' ? new LocalAcademicCatalog() : null) },
    {
      provide: CALENDAR_CONNECTIONS,
      inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock) => (config.mode === 'local' ? new LocalCalendarConnections(clock) : noCalendarConnections),
    },
    Profiles,
    { provide: AvailabilityReader, inject: [APP_CONFIG, Profiles, CLOCK], useFactory: availabilityReader },
    Topics,
  ],
})
export class BoomerangModule {}
