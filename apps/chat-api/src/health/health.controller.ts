import { Controller, Get } from '@nestjs/common';
import { HEALTH_ROUTE, HEALTH_STATUS_OK } from './health.constants.js';

/** Response payload returned by the health check endpoint. */
export interface HealthResponse {
  status: typeof HEALTH_STATUS_OK;
}

/** Exposes a lightweight liveness endpoint for the chat API. */
@Controller(HEALTH_ROUTE)
export class HealthController {
  /** Returns the current service status. */
  @Get()
  check(): HealthResponse {
    return { status: HEALTH_STATUS_OK };
  }
}
