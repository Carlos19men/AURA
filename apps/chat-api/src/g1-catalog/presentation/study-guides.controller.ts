import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import {
  StudyGuidesService,
  type GenerateStudyGuideResult,
  type PublishStudyGuideNotionResult,
  type SavedStudyGuide,
} from '../application/study-guides.service.js';
import { NotionConnectionService } from '../application/notion-connection.service.js';
import {
  G1_SYNCNOTES_STUDY_GUIDE_PUBLISH_NOTION_ROUTE,
  G1_SYNCNOTES_STUDY_GUIDES_ROUTE_PREFIX,
  StudyGuideError,
} from '../domain/study-guide.constants.js';
import { G1_SYNCNOTES_SWAGGER_TAG } from '../g1-catalog.constants.js';

interface GenerateStudyGuideBody {
  materialIds?: unknown;
  title?: unknown;
}

interface PublishStudyGuideNotionBody {
  documentId?: unknown;
  parentPageUrl?: unknown;
  notionToken?: unknown;
}

/** Authenticated controller for generating and publishing SyncNotes study guides. */
@ApiTags(G1_SYNCNOTES_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCNOTES_STUDY_GUIDES_ROUTE_PREFIX)
export class StudyGuidesController {
  constructor(
    private readonly studyGuidesService: StudyGuidesService,
    private readonly notionConnections: NotionConnectionService,
  ) {}

  /** Lists the caller's saved study guides; their text is read as a private document. */
  @Get()
  @ApiOperation({ summary: 'List own saved study guides' })
  async listStudyGuides(@CurrentUser() user: AuthenticatedUser): Promise<SavedStudyGuide[]> {
    return this.studyGuidesService.listStudyGuides(user.userId);
  }

  /** Generates a private Spanish Markdown study guide from 1..8 readable materials. */
  @Post()
  @LimitPerUser(UserRateLimits.STUDY_GUIDE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Generate a consolidated study guide from SyncNotes materials' })
  async generateStudyGuide(
    @Body() body: GenerateStudyGuideBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<GenerateStudyGuideResult> {
    try {
      return await this.studyGuidesService.generateStudyGuide({
        user,
        materialIds: body?.materialIds,
        title: body?.title,
      });
    } catch (error) {
      if (error instanceof StudyGuideError) {
        throw new HttpException({ code: error.code, message: error.message }, error.httpStatus);
      }
      throw error;
    }
  }

  /** Publishes an owned Markdown study guide as a child page in Notion. */
  @Post(G1_SYNCNOTES_STUDY_GUIDE_PUBLISH_NOTION_ROUTE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Publish an owned study guide document to Notion' })
  async publishToNotion(
    @Body() body: PublishStudyGuideNotionBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PublishStudyGuideNotionResult> {
    try {
      const typedToken = typeof body?.notionToken === 'string' ? body.notionToken.trim() : '';
      const result = await this.studyGuidesService.publishToNotion({
        user,
        documentId: body?.documentId,
        parentPageUrl: body?.parentPageUrl,
        notionToken: typedToken || (await this.notionConnections.getToken(user.userId)),
      });
      if (typedToken) {
        await this.notionConnections.save(user.userId, typedToken);
      }
      return result;
    } catch (error) {
      if (error instanceof StudyGuideError) {
        throw new HttpException({ code: error.code, message: error.message }, error.httpStatus);
      }
      throw error;
    }
  }
}
