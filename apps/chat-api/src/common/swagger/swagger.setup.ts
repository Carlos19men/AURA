import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE_NAME } from '../../auth/auth.constants.js';
import { NODE_ENV_PRODUCTION } from '../constants/app.constants.js';

/** Route path where Swagger UI is mounted. */
export const SWAGGER_DOCS_ROUTE = 'docs';

/** Security scheme identifier used for the HttpOnly AURA session cookie in OpenAPI. */
export const SESSION_COOKIE_AUTH_NAME = 'auraSessionCookie';

/** Builds the OpenAPI specification for the AURA chat API. */
export function createSwaggerDocument(app: INestApplication): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('AURA Chat API')
    .setDescription(
      'REST API for AURA authentication, private user conversations, ordered messages, and health checks.',
    )
    .setVersion('0.0.1')
    .addCookieAuth(
      SESSION_COOKIE_NAME,
      {
        type: 'apiKey',
        in: 'cookie',
        name: SESSION_COOKIE_NAME,
        description: 'HttpOnly opaque AURA session cookie issued after Google UCAB login.',
      },
      SESSION_COOKIE_AUTH_NAME,
    )
    .build();

  return SwaggerModule.createDocument(app, swaggerConfig);
}

/** Returns whether Swagger UI should be registered for the given NODE_ENV value. */
export function shouldEnableSwagger(nodeEnv?: string): boolean {
  return nodeEnv !== NODE_ENV_PRODUCTION;
}

/** Registers Swagger UI at /docs on the provided NestJS application instance. */
export function setupSwagger(app: INestApplication): OpenAPIObject {
  const document = createSwaggerDocument(app);
  SwaggerModule.setup(SWAGGER_DOCS_ROUTE, app, document);
  return document;
}
