import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { SyncacademiaModule } from './syncacademia/syncacademia.module.js';
import { SyncnotesModule } from './syncnotes/syncnotes.module.js';

@Module({
  imports: [SyncacademiaModule, SyncnotesModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
