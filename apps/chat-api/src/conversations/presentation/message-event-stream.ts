import { HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { AGENT_ERROR_MESSAGES, AgentErrorCode } from '../../agent/agent.constants.js';
import type { AgentProgressEvent } from '../../agent/domain/agent.types.js';
import type { SendMessageResponseDto } from './dto/conversations.dto.js';

const EVENT_STREAM_MEDIA_TYPE = 'text/event-stream';

/** Event written to a live message response. */
export type MessageStreamEvent =
  | AgentProgressEvent
  | { type: 'done'; result: SendMessageResponseDto }
  | { type: 'error'; status: number; code: string; message: string };

/** Tells whether the client asked to follow the answer live. */
export function acceptsEventStream(accept: string | undefined): boolean {
  return accept?.includes(EVENT_STREAM_MEDIA_TYPE) ?? false;
}

function toErrorEvent(error: unknown): MessageStreamEvent {
  const status =
    error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
  const body: unknown = error instanceof HttpException ? error.getResponse() : null;
  const { code, message } = (typeof body === 'object' && body ? body : {}) as {
    code?: string;
    message?: string;
  };
  return {
    type: 'error',
    status,
    code: code ?? AgentErrorCode.AGENT_EXECUTION_FAILED,
    message: message ?? AGENT_ERROR_MESSAGES[AgentErrorCode.AGENT_EXECUTION_FAILED],
  };
}

/**
 * Server-sent events over one HTTP response. Headers go out with the first event, so a
 * failure before any progress still reaches the client as a normal HTTP error.
 */
export class MessageEventStream {
  constructor(private readonly response: Response) {}

  send(event: MessageStreamEvent): void {
    // The turn keeps running after a disconnect so that its answer is still saved.
    if (this.response.destroyed) {
      return;
    }
    if (!this.response.headersSent) {
      this.response.setHeader('Content-Type', EVENT_STREAM_MEDIA_TYPE);
      this.response.setHeader('Cache-Control', 'no-cache, no-transform');
      this.response.setHeader('X-Accel-Buffering', 'no');
    }
    this.response.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  end(event: MessageStreamEvent): void {
    this.send(event);
    this.response.end();
  }

  fail(error: unknown): void {
    if (!this.response.headersSent) {
      throw error;
    }
    this.end(toErrorEvent(error));
  }
}
