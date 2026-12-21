import { Controller, Get, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ChronoStudyModule } from './chronostudy/chronostudy.module.js';
import { VeritasModule } from './veritas/veritas.module.js';

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [ChronoStudyModule, VeritasModule],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply((_req: IncomingMessage, res: ServerResponse, next: () => void) => {
        res.setHeader('Cache-Control', 'private, no-store');
        next();
      })
      .forRoutes('api/v1/*path');
  }
}
