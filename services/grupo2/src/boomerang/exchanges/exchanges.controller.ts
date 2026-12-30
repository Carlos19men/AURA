import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Exchanges } from './exchanges.js';

@Controller()
export class ExchangesController {
  constructor(@Inject(Exchanges) private readonly exchanges: Exchanges) {}

  @Post('intercambios/:exchangeId/respuesta')
  @HttpCode(200)
  @Operation('boomerang_responder_intercambio')
  respond(@CurrentCall() call: Call) { return this.exchanges.respond(call); }
}
