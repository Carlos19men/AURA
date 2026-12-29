export type ServiceId = 'g2.boomerang' | 'g2.refcheck';

export interface OperationPolicy {
  service: ServiceId;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  permission: string;
  confirmation: boolean;
}

// Authorization matrix. test/http/matrix.spec.ts fails if it differs from the OpenAPI documents.
export const OPERATIONS = {
  boomerang_consultar_perfil: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/perfil', permission: 'boomerang:read', confirmation: false },
  boomerang_actualizar_perfil: { service: 'g2.boomerang', method: 'PUT', path: '/api/v1/boomerang/perfil', permission: 'boomerang:write', confirmation: true },
  boomerang_eliminar_datos: { service: 'g2.boomerang', method: 'DELETE', path: '/api/v1/boomerang/perfil', permission: 'boomerang:write', confirmation: true },
  boomerang_consultar_catalogo_temas: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/temas', permission: 'boomerang:read', confirmation: false },
  boomerang_mantener_tema: { service: 'g2.boomerang', method: 'PUT', path: '/api/v1/boomerang/temas/{topicId}', permission: 'boomerang:admin', confirmation: true },
  boomerang_consultar_disponibilidad: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/disponibilidad', permission: 'boomerang:read', confirmation: false },
  boomerang_listar_rondas: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/rondas', permission: 'boomerang:read', confirmation: false },
  boomerang_iniciar_ronda: { service: 'g2.boomerang', method: 'POST', path: '/api/v1/boomerang/rondas', permission: 'boomerang:admin', confirmation: true },
  boomerang_consultar_ronda: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/rondas/{roundId}', permission: 'boomerang:read', confirmation: false },
  boomerang_consultar_operacion: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/operaciones/{operationId}', permission: 'boomerang:read', confirmation: false },
  boomerang_listar_intercambios: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/intercambios', permission: 'boomerang:read', confirmation: false },
  boomerang_consultar_intercambio: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/intercambios/{exchangeId}', permission: 'boomerang:read', confirmation: false },
  boomerang_responder_intercambio: { service: 'g2.boomerang', method: 'POST', path: '/api/v1/boomerang/intercambios/{exchangeId}/respuesta', permission: 'boomerang:write', confirmation: true },
  boomerang_cancelar_intercambio: { service: 'g2.boomerang', method: 'POST', path: '/api/v1/boomerang/intercambios/{exchangeId}/cancelacion', permission: 'boomerang:write', confirmation: true },
  boomerang_valorar_sesion: { service: 'g2.boomerang', method: 'POST', path: '/api/v1/boomerang/sesiones/{sessionId}/valoracion', permission: 'boomerang:write', confirmation: true },
  boomerang_consultar_balance: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/balance', permission: 'boomerang:read', confirmation: false },
  boomerang_consultar_puntos: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/puntos', permission: 'boomerang:read', confirmation: false },
  boomerang_listar_movimientos_puntos: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/puntos/movimientos', permission: 'boomerang:read', confirmation: false },
  boomerang_consultar_mapa_demanda: { service: 'g2.boomerang', method: 'GET', path: '/api/v1/boomerang/mapa-demanda', permission: 'boomerang:coordination', confirmation: false },
  refcheck_iniciar_auditoria: { service: 'g2.refcheck', method: 'POST', path: '/api/v1/refcheck/auditorias', permission: 'refcheck:write', confirmation: false },
  refcheck_listar_auditorias: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias', permission: 'refcheck:read', confirmation: false },
  refcheck_eliminar_datos: { service: 'g2.refcheck', method: 'DELETE', path: '/api/v1/refcheck/auditorias', permission: 'refcheck:write', confirmation: true },
  refcheck_consultar_operacion: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/operaciones/{operationId}', permission: 'refcheck:read', confirmation: false },
  refcheck_consultar_auditoria: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias/{auditId}', permission: 'refcheck:read', confirmation: false },
  refcheck_eliminar_auditoria: { service: 'g2.refcheck', method: 'DELETE', path: '/api/v1/refcheck/auditorias/{auditId}', permission: 'refcheck:write', confirmation: true },
  refcheck_listar_referencias: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias/{auditId}/referencias', permission: 'refcheck:read', confirmation: false },
  refcheck_consultar_referencia: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}', permission: 'refcheck:read', confirmation: false },
  refcheck_resolver_referencia: { service: 'g2.refcheck', method: 'PUT', path: '/api/v1/refcheck/auditorias/{auditId}/referencias/{referenceId}/resolucion', permission: 'refcheck:write', confirmation: true },
  refcheck_consultar_cruce_citas: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias/{auditId}/citas', permission: 'refcheck:read', confirmation: false },
  refcheck_exportar_bibliografia: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/auditorias/{auditId}/bibliografia', permission: 'refcheck:read', confirmation: false },
  refcheck_compartir_reporte: { service: 'g2.refcheck', method: 'POST', path: '/api/v1/refcheck/auditorias/{auditId}/comparticiones', permission: 'refcheck:share', confirmation: true },
  refcheck_revocar_comparticion: { service: 'g2.refcheck', method: 'DELETE', path: '/api/v1/refcheck/auditorias/{auditId}/comparticiones/{shareId}', permission: 'refcheck:share', confirmation: true },
  refcheck_consultar_fuentes: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/fuentes', permission: 'refcheck:read', confirmation: false },
  refcheck_consultar_catalogo_local: { service: 'g2.refcheck', method: 'GET', path: '/api/v1/refcheck/catalogo-local', permission: 'refcheck:read', confirmation: false },
  refcheck_mantener_registro_local: { service: 'g2.refcheck', method: 'PUT', path: '/api/v1/refcheck/catalogo-local/{recordId}', permission: 'refcheck:admin', confirmation: true },
} as const satisfies Record<string, OperationPolicy>;

export type OperationId = keyof typeof OPERATIONS;

export const policyOf = (id: OperationId): OperationPolicy => OPERATIONS[id];

// Every write in the contracts requires Idempotency-Key and no query does.
export const isWrite = (policy: OperationPolicy) => policy.method !== 'GET';
