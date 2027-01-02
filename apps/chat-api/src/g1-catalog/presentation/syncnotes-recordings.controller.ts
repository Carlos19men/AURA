import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import {
  SyncnotesRecordingsService,
  type RecordingJobStatusResponse,
} from '../application/syncnotes-recordings.service.js';
import {
  G1_SYNCNOTES_RECORDING_DETAIL_ROUTE,
  G1_SYNCNOTES_RECORDINGS_ROUTE_PREFIX,
  RECORDING_MAGIC_HEADER_BYTES,
  RECORDING_MAX_FILE_BYTES,
  RECORDING_UPLOAD_FIELD_NAME,
  RECORDING_VOCABULARY_FIELD_NAME,
  RecordingErrorCode,
  SyncnotesRecordingError,
} from '../domain/syncnotes-recording.constants.js';
import {
  hasValidAudioMagicBytes,
  parseRecordingVocabulary,
  validateRecordingExtension,
} from '../domain/syncnotes-recording.validator.js';
import { G1_SYNCNOTES_SWAGGER_TAG } from '../g1-catalog.constants.js';

interface DiskUploadedFile {
  path: string;
  originalname: string;
  size: number;
}

async function readMagicHeader(filePath: string): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(RECORDING_MAGIC_HEADER_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, RECORDING_MAGIC_HEADER_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Authenticated controller for uploading long class audio recordings and polling transcription jobs.
 * Streams uploads to disk so recordings up to 200 MB are never held whole in memory.
 */
@ApiTags(G1_SYNCNOTES_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCNOTES_RECORDINGS_ROUTE_PREFIX)
export class SyncnotesRecordingsController {
  constructor(private readonly recordingsService: SyncnotesRecordingsService) {}

  @Post()
  @LimitPerUser(UserRateLimits.RECORDING)
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(
    FileInterceptor(RECORDING_UPLOAD_FIELD_NAME, {
      dest: process.env[EnvKey.RECORDINGS_TEMP_DIR]?.trim() || tmpdir(),
      limits: {
        fileSize: RECORDING_MAX_FILE_BYTES,
        files: 1,
        fields: 1,
        fieldSize: 8 * 1024,
      },
    }),
  )
  @ApiOperation({ summary: 'Upload an MP3, M4A, or WAV recording for background transcription' })
  async uploadRecording(
    @UploadedFile() file: DiskUploadedFile | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Body(RECORDING_VOCABULARY_FIELD_NAME) vocabulary?: string,
  ): Promise<{ recordingId: string }> {
    if (!file) {
      throw new HttpException(
        { code: RecordingErrorCode.RECORDING_REQUIRED },
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      if (file.size === 0) {
        throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_EMPTY);
      }
      if (file.size > RECORDING_MAX_FILE_BYTES) {
        throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_TOO_LARGE);
      }

      const { extension, mimeType } = validateRecordingExtension(file.originalname);
      const header = await readMagicHeader(file.path);
      if (!hasValidAudioMagicBytes(header, extension)) {
        throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_SIGNATURE_MISMATCH);
      }

      return await this.recordingsService.startRecordingJob({
        ownerId: user.userId,
        tempFilePath: file.path,
        originalName: file.originalname,
        mimeType,
        sizeBytes: file.size,
        vocabulary: parseRecordingVocabulary(vocabulary),
      });
    } catch (error) {
      await unlink(file.path).catch(() => undefined);
      if (error instanceof SyncnotesRecordingError) {
        throw new HttpException({ code: error.code, message: error.message }, error.httpStatus);
      }
      throw error;
    }
  }

  @Get(G1_SYNCNOTES_RECORDING_DETAIL_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get the status and result of a recording transcription job' })
  async getRecordingStatus(
    @Param('recordingId') recordingId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RecordingJobStatusResponse> {
    try {
      return await this.recordingsService.getJobStatus(recordingId, user.userId);
    } catch (error) {
      if (error instanceof SyncnotesRecordingError) {
        throw new HttpException({ code: error.code, message: error.message }, error.httpStatus);
      }
      throw error;
    }
  }
}
