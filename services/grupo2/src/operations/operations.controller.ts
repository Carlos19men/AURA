import { Controller, Get, Inject } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../shared/http.js';
import { Jobs } from './jobs.js';

@Controller('api/v1')
export class OperationsController {
  constructor(@Inject(Jobs) private readonly jobs: Jobs) {}

  @Get('refcheck/operaciones/:operationId')
  @Operation('refcheck_consultar_operacion')
  refcheck(@CurrentCall() call: Call) {
    return this.jobs.read(call);
  }

  @Get('boomerang/operaciones/:operationId')
  @Operation('boomerang_consultar_operacion')
  boomerang(@CurrentCall() call: Call) {
    return this.jobs.read(call);
  }
}
