import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { contract } from '../contracts.js';
import { Access } from '../shared/access.js';
import { Database, type Transaction } from '../shared/database.js';
import { Fault, success, validId } from '../shared/http.js';
import { Documents, type Draft } from './documents.js';
import { textExport } from './export.js';
import { resultExpiry } from './queue.js';
import type { ReviewResult } from './review.js';

const validDraft = contract<Draft>('veritas', 'Draft');

async function owned(tx: Transaction, ownerId: string, id: string) {
  if (!validId(id)) throw new Fault(404, 'REVIEW_NOT_FOUND');
  const row = await tx.review.findFirst({ where: { id, ownerId, expiresAt: { gt: new Date() } } });
  if (!row) throw new Fault(404, 'REVIEW_NOT_FOUND');
  return row;
}

function job(operationId: string, status: 'queued' | 'processing' = 'queued') {
  return { operationId, status, statusUrl: '/api/v1/veritas/operaciones/' + operationId };
}

@Controller('api/v1/veritas')
export class VeritasController {
  constructor(
    @Inject(Access) private readonly access: Access,
    @Inject(Database) private readonly db: Database,
    @Inject(Documents) private readonly documents: Documents,
  ) {}

  @Post('auditorias')
  @HttpCode(202)
  async audit(@Headers() headers: IncomingHttpHeaders, @Body() body: Draft) {
    const intent = await this.access.write(headers, 'veritas_audit', body);
    if (!validDraft(body) || !body.documentId.trim()) throw new Fault(422, 'INVALID_DRAFT');
    const { ownerId } = intent;
    const { documentId, format } = body;
    const id = await this.db.once(
      intent,
      async (tx, id) => {
        const size = await this.documents.size(ownerId, documentId);
        if (size === null) throw new Fault(403, 'DOCUMENT_ACCESS_DENIED');
        if (!Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024)
          throw new Fault(422, 'INVALID_SIZE');
        await tx.review.create({ data: { id, ownerId, documentId, format, expiresAt: resultExpiry() } });
        return id;
      },
      async (tx, id) => (await owned(tx, ownerId, id)).id,
    );
    // Replay the original acceptance. The status URL always returns the current state.
    return success(job(id), [], [], intent.requestId);
  }

  @Get('operaciones/:operationId')
  async status(
    @Headers() headers: IncomingHttpHeaders,
    @Param('operationId') operationId: string,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const ownerId = await this.access.read(headers, 'veritas:read');
    const { state: status, expiresAt, result } = await owned(this.db, ownerId, operationId);
    if (status === 'queued' || status === 'processing') {
      response.setHeader('Retry-After', '5');
      return success(job(operationId, status));
    }
    if (status === 'failed') return success({ operationId, status, error: result });
    const { claims, findings, warnings, missingFields } = result as ReviewResult;
    return success(
      { operationId, status, expiresAt: expiresAt.toISOString(), claims, findings },
      warnings,
      missingFields,
    );
  }

  @Get('operaciones/:operationId/exportaciones/:style')
  async export(
    @Headers() headers: IncomingHttpHeaders,
    @Param('operationId') id: string,
    @Param('style') style: string,
  ) {
    const ownerId = await this.access.read(headers, 'veritas:read');
    if (style !== 'report' && style !== 'apa7' && style !== 'ieee') throw new Fault(400, 'INVALID_STYLE');
    const row = await owned(this.db, ownerId, id);
    if (row.state !== 'succeeded') throw new Fault(409, 'REVIEW_NOT_READY');
    return textExport(row.result as ReviewResult, style);
  }
}
