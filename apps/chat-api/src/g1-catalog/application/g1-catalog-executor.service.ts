import { Injectable } from '@nestjs/common';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1ConfirmationPolicy,
  G1IdempotencyPolicy,
  G1OperationCategory,
} from '../g1-catalog.constants.js';
import {
  G1CatalogError,
  type G1ExecutionRequest,
  type G1ExecutionResult,
  type G1OperationDefinition,
} from '../domain/g1-operation.types.js';
import {
  getG1Operation,
  listAdminOperations,
  listAllG1Operations,
  listEnabledAgentTools,
  listEnabledInternalOperations,
} from '../domain/g1-operations.catalog.js';
import { G1HttpAdapter } from '../infrastructure/g1-http.adapter.js';

/**
 * Closed-catalog execution gateway for Grupo 1 operations.
 * Enforces operation allowlisting, separation of agent/internal/admin surfaces,
 * role and confirmation gates, and strict input/output contract validation.
 */
@Injectable()
export class G1CatalogExecutorService {
  constructor(private readonly httpAdapter: G1HttpAdapter) {}

  /** Returns all operations registered in the closed G1 catalog. */
  listCatalog(): readonly G1OperationDefinition[] {
    return listAllG1Operations();
  }

  /** Returns ONLY enabled operations exposed to the LLM agent. */
  listAgentTools(): readonly G1OperationDefinition[] {
    return listEnabledAgentTools();
  }

  /** Returns ONLY enabled internal platform operations (never exposed to the LLM agent). */
  listInternalOperations(): readonly G1OperationDefinition[] {
    return listEnabledInternalOperations();
  }

  /** Returns administrative operations (restricted to ADMIN role and admin caller context). */
  listAdminOperations(): readonly G1OperationDefinition[] {
    return listAdminOperations();
  }

  /**
   * Validates policy, permissions, confirmation, input, and output, then executes
   * a single approved Grupo 1 operation via the configured HTTP adapter.
   */
  async execute<TData = Record<string, unknown>>(
    request: G1ExecutionRequest,
  ): Promise<G1ExecutionResult<TData>> {
    const operation = getG1Operation(request.operationId);
    if (!operation) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_NOT_ALLOWED, {
        details: { operationId: request.operationId },
      });
    }

    this.assertCallerAndRoleAuthorized(operation, request);

    if (!operation.enabled || !operation.validateInput || !operation.validateOutput) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_NOT_ENABLED, {
        details: {
          operationId: operation.operationId,
          implementationStatus: operation.implementationStatus,
        },
      });
    }

    if (
      operation.confirmationPolicy === G1ConfirmationPolicy.EXPLICIT &&
      !request.confirmationId?.trim()
    ) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_CONFIRMATION_REQUIRED, {
        details: {
          operationId: operation.operationId,
          confirmationPolicy: operation.confirmationPolicy,
        },
      });
    }

    if (
      operation.idempotencyPolicy === G1IdempotencyPolicy.REQUIRED &&
      !request.idempotencyKey?.trim()
    ) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_IDEMPOTENCY_KEY_REQUIRED, {
        details: {
          operationId: operation.operationId,
          idempotencyPolicy: operation.idempotencyPolicy,
        },
      });
    }

    const inputValidation = operation.validateInput(request.input ?? {}, request.user);
    if (!inputValidation.ok) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_INVALID_INPUT, {
        details: {
          operationId: operation.operationId,
          errors: inputValidation.errors,
        },
      });
    }

    const response = await this.httpAdapter.send({
      operation,
      user: request.user,
      validatedInput: inputValidation.value,
      idempotencyKey: request.idempotencyKey,
      confirmationId: request.confirmationId,
      requestId: request.requestId,
      correlationId: request.correlationId,
    });

    const outputValidation = operation.validateOutput(response.body);
    if (!outputValidation.ok) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_INVALID_OUTPUT, {
        details: {
          operationId: operation.operationId,
          errors: outputValidation.errors,
        },
      });
    }

    return {
      operationId: operation.operationId,
      service: operation.service,
      method: operation.method,
      resolvedPath: response.resolvedPath,
      status: response.status,
      data: outputValidation.value as TData,
      durationMs: response.durationMs,
    };
  }

  private assertCallerAndRoleAuthorized(
    operation: G1OperationDefinition,
    request: G1ExecutionRequest,
  ): void {
    const isRoleAllowed = operation.allowedRoles.includes(request.user.role);
    if (!isRoleAllowed) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER, {
        details: {
          operationId: operation.operationId,
          callerContext: request.callerContext,
          category: operation.category,
        },
      });
    }

    if (request.callerContext === G1CallerContext.AGENT) {
      if (operation.category !== G1OperationCategory.AGENT_TOOL || !operation.agentExposed) {
        throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER, {
          details: {
            operationId: operation.operationId,
            callerContext: request.callerContext,
            category: operation.category,
          },
        });
      }
      return;
    }

    if (
      request.callerContext === G1CallerContext.PLATFORM_INTERNAL &&
      operation.category === G1OperationCategory.ADMIN
    ) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER, {
        details: {
          operationId: operation.operationId,
          callerContext: request.callerContext,
          category: operation.category,
        },
      });
    }
  }
}
