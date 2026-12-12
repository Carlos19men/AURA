import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SyncnotesService } from './syncnotes.service.js';

@ApiTags('SyncNotes')
@Controller('api/v1/syncnotes')
export class SyncnotesController {
  constructor(private readonly syncnotesService: SyncnotesService) {}

  @Get()
  @ApiOperation({ summary: 'Comprueba que SyncNotes está cargado' })
  @ApiOkResponse({ description: 'Estado operativo del módulo SyncNotes' })
  getHealth() {
    return this.syncnotesService.getHealth();
  }
}
