import { Controller, Get, Header, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { type ApiResponse, type Call, CurrentCall, Operation } from '../../shared/http.js';
import { RoundQueries } from './queries.js';
import { ManualRounds } from './worker.js';

@Controller()
export class RoundsController {
  constructor(
    @Inject(RoundQueries) private readonly queries: RoundQueries,
    @Inject(ManualRounds) private readonly manual: ManualRounds,
  ) {}

  @Post('rondas')
  @HttpCode(202)
  @Operation('boomerang_iniciar_ronda')
  start(@CurrentCall() call: Call) { return this.manual.start(call); }

  @Get('rondas')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_listar_rondas')
  rounds(@CurrentCall() call: Call) { return this.queries.listRounds(call); }

  @Get('rondas/:roundId')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_consultar_ronda')
  round(@CurrentCall() call: Call) { return this.queries.getRound(call); }

  @Get('intercambios')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_listar_intercambios')
  async exchanges(@CurrentCall() call: Call, @Res({ passthrough: true }) response: ApiResponse) {
    const { occupancy, list } = await this.queries.listExchanges(call);
    response.setHeader('X-Occupancy-Version', occupancy);
    return list;
  }

  @Get('intercambios/:exchangeId')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_consultar_intercambio')
  exchange(@CurrentCall() call: Call) { return this.queries.getExchange(call); }
}
