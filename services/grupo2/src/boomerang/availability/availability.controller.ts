import { Controller, Get, Header, Inject } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { PartialResult } from '../../shared/envelope.js';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { AvailabilityReader } from './reader.js';

@Controller('disponibilidad')
export class AvailabilityController {
  constructor(
    @Inject(AvailabilityReader) private readonly reader: AvailabilityReader,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_consultar_disponibilidad')
  async read(@CurrentCall() call: Call) {
    const { from, to } = call.input.query;
    if (typeof from !== 'string' || typeof to !== 'string') throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
    const data = await this.reader.read(call.actor.subject, { from, to });
    return this.config.mode === 'local'
      ? new PartialResult(data, ['Modo local. Los horarios y las ocupaciones son simulados. No se consultó Google Calendar.'])
      : data;
  }
}
