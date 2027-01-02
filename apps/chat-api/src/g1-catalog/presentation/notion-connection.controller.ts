import { Controller, Delete, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { NotionConnectionService } from '../application/notion-connection.service.js';
import { G1_SYNCNOTES_SWAGGER_TAG } from '../g1-catalog.constants.js';

/** Lets a student see whether a Notion token is stored and remove it. Never returns it. */
@ApiTags(G1_SYNCNOTES_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller('g1/notion/connection')
export class NotionConnectionController {
  constructor(private readonly connections: NotionConnectionService) {}

  @Get()
  @ApiOperation({ summary: 'Whether the student has a stored Notion token' })
  async status(@CurrentUser() user: AuthenticatedUser): Promise<{ saved: boolean }> {
    return { saved: (await this.connections.getToken(user.userId)) !== null };
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Forget the stored Notion token' })
  async forget(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.connections.forget(user.userId);
  }
}
