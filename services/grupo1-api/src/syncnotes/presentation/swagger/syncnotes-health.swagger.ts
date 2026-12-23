import { applyStackedDecorators } from './apply-stacked-decorators.js';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { SyncnotesSwaggerText } from '../../syncnotes.constants.js';

/** Applies OpenAPI documentation for the SyncNotes health endpoint. */
export function ApiSyncnotesHealth() {
  return applyStackedDecorators(
    ApiOperation({ summary: SyncnotesSwaggerText.HEALTH_SUMMARY }),
    ApiOkResponse({ description: SyncnotesSwaggerText.HEALTH_OK_DESCRIPTION }),
  );
}
