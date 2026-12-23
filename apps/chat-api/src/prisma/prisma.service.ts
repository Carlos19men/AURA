import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '../../generated/client/index.js';
import { EnvKey } from '../common/constants/app.constants.js';

/**
 * Reusable Prisma service for chat-api modules.
 * Connects lazily so the service can start and serve health checks without CHAT_DATABASE_URL.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private isConnected = false;

  async onModuleInit(): Promise<void> {
    if (!process.env[EnvKey.CHAT_DATABASE_URL]) {
      return;
    }

    await this.$connect();
    this.isConnected = true;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.isConnected) {
      return;
    }

    await this.$disconnect();
    this.isConnected = false;
  }
}
