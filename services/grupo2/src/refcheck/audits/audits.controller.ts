import { Controller, Get, Inject } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { AuditReader } from './audits.js';

@Controller('auditorias')
export class AuditsController {
  constructor(@Inject(AuditReader) private readonly audits: AuditReader) {}

  @Get()
  @Operation('refcheck_listar_auditorias')
  list(@CurrentCall() call: Call) {
    return this.audits.list(call);
  }

  @Get(':auditId')
  @Operation('refcheck_consultar_auditoria')
  detail(@CurrentCall() call: Call) {
    return this.audits.detail(call);
  }

  @Get(':auditId/referencias')
  @Operation('refcheck_listar_referencias')
  references(@CurrentCall() call: Call) {
    return this.audits.references(call);
  }

  @Get(':auditId/referencias/:referenceId')
  @Operation('refcheck_consultar_referencia')
  reference(@CurrentCall() call: Call) {
    return this.audits.reference(call);
  }
}
