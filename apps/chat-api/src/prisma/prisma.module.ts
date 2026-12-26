import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Global database module providing the chat-api PrismaService. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
