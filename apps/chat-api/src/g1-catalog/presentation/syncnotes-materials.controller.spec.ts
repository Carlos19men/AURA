import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
  SyncnotesShareErrorCode,
} from '../g1-catalog.constants.js';
import { SyncnotesMaterialsController } from './syncnotes-materials.controller.js';

const MATERIAL_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'owner-1';
const PEER_ID = 'peer-2';
const DOC_ID = 'doc-123';

const ownerUser: AuthenticatedUser = {
  userId: OWNER_ID,
  email: 'owner@aura.edu',
  displayName: 'Owner Name',
  role: ChatUserRole.USER,
  sessionId: 'sess-owner',
};

const peerUser: AuthenticatedUser = {
  userId: PEER_ID,
  email: 'peer@aura.edu',
  displayName: 'Peer Name',
  role: ChatUserRole.USER,
  sessionId: 'sess-peer',
};

function createMockResponse() {
  const headers = new Map<string, string>();
  const statusFn = vi.fn();
  const sendFn = vi.fn();
  const res = {
    setHeader: vi.fn((key: string, value: string) => {
      headers.set(key, value);
    }),
    status: statusFn.mockImplementation(() => res),
    send: sendFn,
  } as unknown as Response;
  return { res, headers, statusFn, sendFn };
}

function createSut() {
  const g1CatalogExecutor = {
    execute: vi.fn(),
  } as unknown as G1CatalogExecutorService;

  const documentsUseCase = {
    getDocumentContent: vi.fn(),
  } as unknown as DocumentsUseCase;

  const prisma = {
    user: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
  } as unknown as PrismaService;

  const controller = new SyncnotesMaterialsController(
    g1CatalogExecutor,
    documentsUseCase,
    prisma,
  );

  return { controller, g1CatalogExecutor, documentsUseCase, prisma };
}

describe('SyncnotesMaterialsController', () => {
  it('should list owned and shared materials via Grupo 1 when GET materials is called', async () => {
    const { controller, g1CatalogExecutor } = createSut();
    const expected = {
      data: {
        items: [
          {
            materialId: MATERIAL_ID,
            title: 'Shared Notes',
            contributorName: 'Owner Name',
            ownedByMe: false,
          },
        ],
      },
    };
    vi.mocked(g1CatalogExecutor.execute).mockResolvedValueOnce({ data: expected } as never);

    const result = await controller.listMaterials(peerUser);

    expect(g1CatalogExecutor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
      callerContext: G1CallerContext.AGENT,
      user: peerUser,
      input: {},
    });
    expect(result).toEqual(expected);
  });

  it('should map G1CatalogError to HttpException when listing materials fails', async () => {
    const { controller, g1CatalogExecutor } = createSut();
    vi.mocked(g1CatalogExecutor.execute).mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE, {
        httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
      }),
    );

    await expect(controller.listMaterials(peerUser)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });

  it('should return 404 with SHARE_RECIPIENT_NOT_FOUND when email is not an AURA user', async () => {
    const { controller, prisma, g1CatalogExecutor } = createSut();
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);

    await expect(
      controller.shareMaterial(MATERIAL_ID, { email: 'missing@aura.edu' }, ownerUser),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });

    try {
      await controller.shareMaterial(MATERIAL_ID, { email: 'missing@aura.edu' }, ownerUser);
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: SyncnotesShareErrorCode.SHARE_RECIPIENT_NOT_FOUND,
      });
    }

    expect(g1CatalogExecutor.execute).not.toHaveBeenCalled();
  });

  it('should forward ownerName and granteeName from users table when sharing a material', async () => {
    const { controller, prisma, g1CatalogExecutor } = createSut();
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: PEER_ID,
      displayName: 'DB Peer',
    } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: OWNER_ID,
      displayName: 'DB Owner',
    } as never);
    vi.mocked(g1CatalogExecutor.execute).mockResolvedValueOnce({
      data: {
        data: {
          granteeId: PEER_ID,
          granteeName: 'DB Peer',
          grantedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    } as never);

    const result = await controller.shareMaterial(
      MATERIAL_ID,
      { email: '  PEER@AURA.EDU ' },
      ownerUser,
    );

    expect(g1CatalogExecutor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_OTORGAR_PERMISO_MATERIAL,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: ownerUser,
      input: {
        pathParams: { materialId: MATERIAL_ID, granteeId: PEER_ID },
        body: { ownerName: 'DB Owner', granteeName: 'DB Peer' },
      },
    });
    expect(result).toEqual({
      data: {
        granteeId: PEER_ID,
        granteeName: 'DB Peer',
        grantedAt: '2026-01-01T00:00:00.000Z',
      },
    });
  });

  it('should list shares via Grupo 1 when caller owns the material', async () => {
    const { controller, g1CatalogExecutor } = createSut();
    const expected = { data: { items: [{ granteeId: PEER_ID, granteeName: 'DB Peer', grantedAt: '2026-01-01T00:00:00.000Z' }] } };
    vi.mocked(g1CatalogExecutor.execute).mockResolvedValueOnce({ data: expected } as never);

    const result = await controller.listShares(MATERIAL_ID, ownerUser);

    expect(g1CatalogExecutor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_LISTAR_PERMISOS_MATERIAL,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: ownerUser,
      input: { pathParams: { materialId: MATERIAL_ID } },
    });
    expect(result).toEqual(expected);
  });

  it('should revoke share via Grupo 1 when DELETE shares/:userId is called', async () => {
    const { controller, g1CatalogExecutor } = createSut();
    vi.mocked(g1CatalogExecutor.execute).mockResolvedValueOnce({
      data: { data: { revoked: true } },
    } as never);

    const result = await controller.revokeShare(MATERIAL_ID, PEER_ID, ownerUser);

    expect(g1CatalogExecutor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_REVOCAR_PERMISO_MATERIAL,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: ownerUser,
      input: { pathParams: { materialId: MATERIAL_ID, granteeId: PEER_ID } },
    });
    expect(result).toEqual({ data: { revoked: true } });
  });

  it('should block original before sharing, allow after sharing, and block after revoke', async () => {
    const { controller, g1CatalogExecutor, documentsUseCase } = createSut();
    const pdfBytes = Buffer.from('%PDF-1.4 sample');
    const sharedSet = new Set<string>();

    vi.mocked(g1CatalogExecutor.execute).mockImplementation(async (req) => {
      if (req.operationId === G1OperationId.SYNCNOTES_OTORGAR_PERMISO_MATERIAL) {
        sharedSet.add(req.input?.pathParams?.granteeId as string);
        return { data: { data: { granteeId: PEER_ID, granteeName: 'Peer', grantedAt: 'now' } } } as never;
      }
      if (req.operationId === G1OperationId.SYNCNOTES_REVOCAR_PERMISO_MATERIAL) {
        sharedSet.delete(req.input?.pathParams?.granteeId as string);
        return { data: { data: { revoked: true } } } as never;
      }
      if (req.user.userId !== OWNER_ID && !sharedSet.has(req.user.userId)) {
        throw new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
          httpStatus: HttpStatus.NOT_FOUND,
        });
      }
      return {
        data: {
          materialId: MATERIAL_ID,
          ownerExternalId: OWNER_ID,
          source: { documentId: DOC_ID },
        },
      } as never;
    });

    vi.mocked(documentsUseCase.getDocumentContent).mockResolvedValue({
      fileName: 'notes.pdf',
      mediaType: 'application/pdf',
      buffer: pdfBytes,
    });

    // Before sharing: peer is denied and document storage is not touched.
    const beforeRes = createMockResponse();
    await expect(controller.getOriginal(MATERIAL_ID, peerUser, beforeRes.res)).rejects.toThrow(
      HttpException,
    );
    expect(documentsUseCase.getDocumentContent).not.toHaveBeenCalled();

    // Share with peer.
    const { prisma } = { prisma: (controller as unknown as { prisma: PrismaService }).prisma };
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: PEER_ID,
      displayName: 'Peer',
    } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: OWNER_ID,
      displayName: 'Owner',
    } as never);
    await controller.shareMaterial(MATERIAL_ID, { email: 'peer@aura.edu' }, ownerUser);

    // After sharing: peer can stream the owner's original file.
    const afterShareRes = createMockResponse();
    await controller.getOriginal(MATERIAL_ID, peerUser, afterShareRes.res);
    expect(documentsUseCase.getDocumentContent).toHaveBeenCalledWith(DOC_ID, OWNER_ID);
    expect(afterShareRes.statusFn).toHaveBeenCalledWith(HttpStatus.OK);
    expect(afterShareRes.sendFn).toHaveBeenCalledWith(pdfBytes);
    expect(afterShareRes.headers.get('Content-Type')).toBe('application/pdf');
    expect(afterShareRes.headers.get('X-Content-Type-Options')).toBe('nosniff');

    // Revoke share.
    await controller.revokeShare(MATERIAL_ID, PEER_ID, ownerUser);

    // After revoke: peer is denied again.
    vi.mocked(documentsUseCase.getDocumentContent).mockClear();
    const afterRevokeRes = createMockResponse();
    await expect(controller.getOriginal(MATERIAL_ID, peerUser, afterRevokeRes.res)).rejects.toThrow(
      HttpException,
    );
    expect(documentsUseCase.getDocumentContent).not.toHaveBeenCalled();
  });
});
