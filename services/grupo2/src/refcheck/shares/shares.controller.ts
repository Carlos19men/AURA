import { Controller, Delete, Inject, Post } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Shares } from './shares.js';

@Controller('auditorias/:auditId/comparticiones')
export class SharesController {
  constructor(@Inject(Shares) private readonly shares: Shares) {}

  @Post()
  @Operation('refcheck_compartir_reporte')
  grant(@CurrentCall() call: Call) {
    return this.shares.grant(call);
  }

  @Delete(':shareId')
  @Operation('refcheck_revocar_comparticion')
  revoke(@CurrentCall() call: Call) {
    return this.shares.revoke(call);
  }
}
