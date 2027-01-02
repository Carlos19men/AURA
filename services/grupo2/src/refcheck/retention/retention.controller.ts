import { Controller, Delete, Inject } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Retention } from './retention.js';

@Controller('auditorias')
export class RetentionController {
  constructor(@Inject(Retention) private readonly retention: Retention) {}

  @Delete()
  @Operation('refcheck_eliminar_datos')
  all(@CurrentCall() call: Call) {
    return this.retention.deleteAll(call);
  }

  @Delete(':auditId')
  @Operation('refcheck_eliminar_auditoria')
  one(@CurrentCall() call: Call) {
    return this.retention.deleteAudit(call);
  }
}
