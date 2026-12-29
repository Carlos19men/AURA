import { Controller, Get, Inject, Put } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Topics } from './topics.js';

@Controller('temas')
export class TopicsController {
  constructor(@Inject(Topics) private readonly topics: Topics) {}

  @Get()
  @Operation('boomerang_consultar_catalogo_temas')
  list(@CurrentCall() call: Call) {
    return this.topics.list(call);
  }

  @Put(':topicId')
  @Operation('boomerang_mantener_tema')
  save(@CurrentCall() call: Call) {
    return this.topics.save(call);
  }
}
