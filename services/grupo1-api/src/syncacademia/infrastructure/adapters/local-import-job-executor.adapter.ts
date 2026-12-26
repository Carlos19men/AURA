import { Injectable } from '@nestjs/common';
import type {
  ExecuteImportJobInput,
  ExecuteImportJobResult,
  ImportJobExecutorPort,
} from '../../application/ports/import-job-executor.port.js';
import {
  ImportExecutionOutcome,
  ImportJobChannel,
} from '../../domain/syncacademia.enums.js';
import {
  IMPORT_AMBIGUOUS_INPUT_DETAIL,
  IMPORT_EXECUTION_ERROR_CODE,
  IMPORT_EXECUTION_ERROR_DETAIL,
  IMPORT_NEEDS_INPUT_WARNING,
  IMPORT_RESULT_KIND_CANVAS,
  IMPORT_RESULT_KIND_SCHEDULE,
  LOCAL_EXECUTOR_DOUBLE_WARNING,
  SYNTHETIC_RESULT_REF_PREFIX,
} from '../../syncacademia.constants.js';

/** Handler signature used to customize local executor double outcomes in tests. */
export type LocalExecutorHandler = (
  input: ExecuteImportJobInput,
) => Promise<ExecuteImportJobResult> | ExecuteImportJobResult;

/**
 * Controlled local executor double simulating deferred PDF and Canvas sync
 * processing without an external message broker or real extraction pipeline.
 */
@Injectable()
export class LocalImportJobExecutorAdapter implements ImportJobExecutorPort {
  private handler: LocalExecutorHandler | null = null;

  /** Overrides execution behavior for deterministic unit/integration tests. */
  setHandler(handler: LocalExecutorHandler | null): void {
    this.handler = handler;
  }

  /** Restores the default successful synthetic execution behavior. */
  reset(): void {
    this.handler = null;
  }

  async execute(input: ExecuteImportJobInput): Promise<ExecuteImportJobResult> {
    if (this.handler) {
      return this.handler(input);
    }

    const resultKind =
      input.channel === ImportJobChannel.CANVAS_SYNC
        ? IMPORT_RESULT_KIND_CANVAS
        : IMPORT_RESULT_KIND_SCHEDULE;

    return {
      outcome: ImportExecutionOutcome.SUCCEEDED,
      resultRefs: [
        {
          kind: resultKind,
          id: `${SYNTHETIC_RESULT_REF_PREFIX}${input.operationId}`,
          version: input.sourceVersion,
        },
      ],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING],
      missingFields: [],
    };
  }

  /** Helper building a deterministic `needs_input` outcome for tests. */
  static buildNeedsInputResult(missingFields: string[]): ExecuteImportJobResult {
    return {
      outcome: ImportExecutionOutcome.NEEDS_INPUT,
      resultRefs: [],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING, IMPORT_NEEDS_INPUT_WARNING],
      missingFields,
      errorMessage: IMPORT_AMBIGUOUS_INPUT_DETAIL,
    };
  }

  /** Helper building a deterministic `failed` outcome for tests. */
  static buildFailedResult(): ExecuteImportJobResult {
    return {
      outcome: ImportExecutionOutcome.FAILED,
      resultRefs: [],
      warnings: [LOCAL_EXECUTOR_DOUBLE_WARNING],
      missingFields: [],
      errorCode: IMPORT_EXECUTION_ERROR_CODE,
      errorMessage: IMPORT_EXECUTION_ERROR_DETAIL,
    };
  }
}
