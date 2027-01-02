import { Controller, Get, Inject, Put } from '@nestjs/common';
import { unavailable } from '../../operations/database.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { PartialResult } from '../../shared/envelope.js';
import { type Call, CurrentCall, Operation } from '../../shared/http.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { LOOKUPS, type Lookups } from '../providers/lookups.js';
import { coverage, LocalIndex } from './index.js';
import { invalid, type Upsert } from './records.js';

@Controller()
export class CatalogController {
  constructor(
    @Inject(LocalIndex) private readonly index: LocalIndex,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LOOKUPS) private readonly lookups: Lookups | null,
  ) {}

  @Get('fuentes')
  @Operation('refcheck_consultar_fuentes')
  async sources() {
    const index = await this.index.status();
    const local = this.config.mode === 'local';
    const { lookups } = this;
    const coverageNote = lookups ? 'Obras registradas por editoriales e índices abiertos. Faltan páginas web, leyes, normas y muchas revistas sin DOI.'
      : local ? 'Muestra sintética local. Sin consulta al proveedor externo.'
      : 'Conexión externa pendiente de configurar.';
    // The last call of this process decides. A status request does not spend the quota of a provider.
    const stateOf = (source: 'crossref' | 'openalex') => lookups
      ? lookups[source].reachable ? 'available' : 'unavailable'
      : local ? 'degraded' : 'not_configured';
    const external = (['crossref', 'openalex'] as const).map(source => ({
      source, state: stateOf(source), basis: null, dataAsOf: null, coverageNote,
    }));
    const sources = [...external, { source: 'sib_local', state: index.state, basis: index.basis,
      dataAsOf: index.dataAsOf, coverageNote: coverage(index) }];
    return new PartialResult({ sources, checkedAt: this.clock().toISOString() }, [coverageNote, coverage(index)]);
  }

  @Get('catalogo-local')
  @Operation('refcheck_consultar_catalogo_local')
  async search(@CurrentCall() call: Call) {
    const result = await this.index.search(call.input.query);
    return new PartialResult(result, [coverage(result.index)]);
  }

  @Put('catalogo-local/:recordId')
  @Operation('refcheck_mantener_registro_local')
  save(@CurrentCall() call: Call) {
    const { recordId } = call.input.path;
    if (!recordId) return invalid();
    return this.writes.execute(call, {
      // The guard verifies the current admin permission on every retry. No record has a private owner.
      authorizeReplay: async ({ db }) => { if (!db) return unavailable(); },
      apply: ({ db }) => {
        if (!db) return unavailable();
        return this.index.save(db, recordId, call.input.body as Upsert, call.actor.subject);
      },
    });
  }
}
