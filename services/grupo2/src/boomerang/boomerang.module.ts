import { Module } from '@nestjs/common';
import { CLOCK, type Clock } from '../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../shared/config.js';
import { ACADEMIC_CATALOG, LocalAcademicCatalog } from './academic-catalog.js';
import { availabilityReader, FREE_BUSY, freeBusyReader } from './availability/adapters.js';
import { AvailabilityController } from './availability/availability.controller.js';
import { AvailabilityReader } from './availability/reader.js';
import { CALENDAR_CONNECTIONS, LocalCalendarConnections, noCalendarConnections } from './calendar.js';
import { Exchanges } from './exchanges/exchanges.js';
import { ExchangesController } from './exchanges/exchanges.controller.js';
import { CycleMatcher } from './matching/matcher.js';
import { disabledRules, localRules, POINTS_RULES, Points } from './points/points.js';
import { Profiles } from './profiles/profiles.js';
import { ProfilesController } from './profiles/profiles.controller.js';
import { RoundMatcher } from './rounds/candidates.js';
import { RoundQueries } from './rounds/queries.js';
import { RoundsController } from './rounds/rounds.controller.js';
import { ManualRounds } from './rounds/worker.js';
import { localMeetings, MEETINGS, noMeetings } from './scheduling/meetings.js';
import { ExchangeWorker } from './scheduling/worker.js';
import { Sessions } from './sessions/sessions.js';
import { SessionsController } from './sessions/sessions.controller.js';
import { SessionWorker } from './sessions/worker.js';
import { Topics } from './topics/topics.js';
import { TopicsController } from './topics/topics.controller.js';

@Module({
  controllers: [ProfilesController, TopicsController, AvailabilityController, RoundsController, ExchangesController, SessionsController],
  providers: [
    RoundQueries, ManualRounds, Exchanges, ExchangeWorker, Sessions, SessionWorker, Points,
    { provide: POINTS_RULES, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.mode === 'local' ? localRules : disabledRules) },
    { provide: MEETINGS, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.mode === 'local' ? localMeetings : noMeetings) },
    { provide: RoundMatcher, useClass: CycleMatcher },
    { provide: ACADEMIC_CATALOG, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.mode === 'local' ? new LocalAcademicCatalog() : null) },
    {
      provide: CALENDAR_CONNECTIONS,
      inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock) => (config.mode === 'local' ? new LocalCalendarConnections(clock) : noCalendarConnections),
    },
    Profiles,
    { provide: AvailabilityReader, inject: [APP_CONFIG, Profiles, CLOCK, FREE_BUSY], useFactory: availabilityReader },
    { provide: FREE_BUSY, inject: [APP_CONFIG, CLOCK], useFactory: freeBusyReader },
    Topics,
  ],
})
export class BoomerangModule {}
