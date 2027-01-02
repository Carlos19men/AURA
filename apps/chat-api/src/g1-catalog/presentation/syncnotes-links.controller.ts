import { Body, Controller, HttpCode, HttpException, HttpStatus, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import {
  SyncnotesLinksService,
  type ImportLinkResult,
} from '../application/syncnotes-links.service.js';
import { NotionConnectionService } from '../application/notion-connection.service.js';
import {
  G1_SYNCNOTES_LINKS_ROUTE_PREFIX,
  SyncnotesLinkError,
} from '../domain/syncnotes-link.constants.js';
import { G1_SYNCNOTES_SWAGGER_TAG } from '../g1-catalog.constants.js';

interface RegisterLinkBody {
  url?: unknown;
  notionToken?: unknown;
}

/** Authenticated controller for registering Google Docs or Notion links as study material. */
@ApiTags(G1_SYNCNOTES_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCNOTES_LINKS_ROUTE_PREFIX)
export class SyncnotesLinksController {
  constructor(
    private readonly syncnotesLinksService: SyncnotesLinksService,
    private readonly notionConnections: NotionConnectionService,
  ) {}

  @Post()
  @LimitPerUser(UserRateLimits.IMPORT)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Register a shared Google Doc or Notion page link as Markdown' })
  async registerLink(
    @Body() body: RegisterLinkBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ImportLinkResult> {
    const typedToken = typeof body?.notionToken === 'string' ? body.notionToken.trim() : '';
    try {
      const result = await this.syncnotesLinksService.importFromLink({
        user,
        url: body?.url,
        notionToken: typedToken || (await this.notionConnections.getToken(user.userId)),
      });
      // Only a token that has just worked is kept.
      if (typedToken) {
        await this.notionConnections.save(user.userId, typedToken);
      }
      return result;
    } catch (error) {
      if (error instanceof SyncnotesLinkError) {
        throw new HttpException({ code: error.code, message: error.message }, error.httpStatus);
      }
      throw error;
    }
  }
}
