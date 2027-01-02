import { Controller, Get, Header, HttpCode, Inject, Post } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Points } from '../points/points.js';
import { Sessions } from './sessions.js';

@Controller()
export class SessionsController {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Points) private readonly points: Points,
  ) {}

  @Post('sesiones/:sessionId/valoracion')
  @HttpCode(200)
  @Operation('boomerang_valorar_sesion')
  rate(@CurrentCall() call: Call) { return this.sessions.rate(call); }

  @Get('balance')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_consultar_balance')
  balance(@CurrentCall() call: Call) { return this.sessions.balance(call); }

  @Get('puntos')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_consultar_puntos')
  account(@CurrentCall() call: Call) { return this.points.account(call); }

  @Get('puntos/movimientos')
  @Header('Cache-Control', 'private, no-store')
  @Operation('boomerang_listar_movimientos_puntos')
  movements(@CurrentCall() call: Call) { return this.points.list(call); }
}
