import { Controller, Get, Inject, Put } from '@nestjs/common';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { Profiles } from './profiles.js';

@Controller('perfil')
export class ProfilesController {
  constructor(@Inject(Profiles) private readonly profiles: Profiles) {}

  @Get()
  @Operation('boomerang_consultar_perfil')
  read(@CurrentCall() call: Call) {
    return this.profiles.read(call.actor.subject);
  }

  @Put()
  @Operation('boomerang_actualizar_perfil')
  save(@CurrentCall() call: Call) {
    return this.profiles.save(call);
  }
}
