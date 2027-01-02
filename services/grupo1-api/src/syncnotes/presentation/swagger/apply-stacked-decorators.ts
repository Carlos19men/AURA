import { applyDecorators } from '@nestjs/common';

/**
 * Composes decorators as if they were stacked on the handler (bottom one first), so Swagger
 * lists parameters in the same order as before they were grouped.
 */
export const applyStackedDecorators: typeof applyDecorators = (...decorators) =>
  applyDecorators(...decorators.reverse());
