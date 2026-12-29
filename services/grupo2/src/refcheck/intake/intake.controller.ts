import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { AuditIntake } from './intake.js';

@Controller()
export class IntakeController {
  constructor(@Inject(AuditIntake) private readonly intake: AuditIntake) {}

  @Get('auditorias/:auditId/citas')
  @Operation('refcheck_consultar_cruce_citas')
  citations(@CurrentCall() call: Call) {
    return this.intake.citations(call);
  }

  @Post('auditorias')
  @HttpCode(202)
  @Operation('refcheck_iniciar_auditoria')
  start(@CurrentCall() call: Call) {
    return this.intake.start(call);
  }
}
