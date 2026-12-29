import { randomUUID } from 'node:crypto';
import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Actor } from './identity.js';
import type { OperationId } from './operations.js';

export interface CallInput {
  path: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
}

export interface Call {
  requestId: string;
  operationId: OperationId;
  actor: Actor;
  input: CallInput;
  idempotencyKey: string | undefined;
  confirmationId: string | undefined;
}

export interface ApiRequest {
  headers: Record<string, string | string[] | undefined>;
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
  requestId?: string;
  call?: Call;
}

export interface ApiResponse {
  setHeader(name: string, value: string): void;
  status(code: number): ApiResponse;
  type(value: string): ApiResponse;
  send(body: string): void;
}

export const headerOf = (request: ApiRequest, name: string) => {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
};

export function requestIdOf(request: ApiRequest): string {
  if (!request.requestId) {
    const received = headerOf(request, 'x-request-id');
    request.requestId = received && /^[\w.:-]{1,128}$/.test(received) ? received : randomUUID();
  }
  return request.requestId;
}

const OPERATION = Symbol('OPERATION');
const PUBLIC = Symbol('PUBLIC');

/** Binds a handler to its row in the authorization matrix. */
export const Operation = (id: OperationId) => SetMetadata(OPERATION, id);

/** Opts a non-business handler out of the authorization matrix. */
export const Public = () => SetMetadata(PUBLIC, true);

export const operationOf = (handler: object): OperationId | undefined => Reflect.getMetadata(OPERATION, handler) as OperationId | undefined;

export const isPublic = (handler: object) => Reflect.getMetadata(PUBLIC, handler) === true;

/** The authenticated, validated call. Handlers read input from here and never from the raw request. */
export const CurrentCall = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<ApiRequest>().call);
