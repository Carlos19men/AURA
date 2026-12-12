import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SyncacademiaService } from './syncacademia.service.js';

@ApiTags('SyncAcademia')
@Controller('api/v1/syncacademia')
export class SyncacademiaController {
  constructor(private readonly syncacademiaService: SyncacademiaService) {}

  @Get()
  @ApiOperation({ summary: 'Comprueba que SyncAcademia está cargado' })
  @ApiOkResponse({ description: 'Estado operativo del módulo SyncAcademia' })
  getHealth() {
    return this.syncacademiaService.getHealth();
  }
}
