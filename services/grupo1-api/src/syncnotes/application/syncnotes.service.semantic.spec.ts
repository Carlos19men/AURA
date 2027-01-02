import { describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { SyncnotesSemanticSearchService } from './syncnotes-semantic-search.service.js';
import { SyncnotesService } from './syncnotes.service.js';

describe('SyncnotesService semantic wiring', () => {
  it('should request semantic scores when a consultation has materials', async () => {
    const computeSemanticScores = vi.fn().mockResolvedValue(new Map());
    const moduleRef = await Test.createTestingModule({
      providers: [
        SyncnotesService,
        {
          provide: PrismaService,
          useValue: { studyMaterial: { findMany: vi.fn().mockResolvedValue([{ versions: [] }]) } },
        },
        { provide: SyncnotesImportWorker, useValue: {} },
        {
          provide: MaterialAccessService,
          useValue: {
            resolveActor: vi.fn().mockResolvedValue({ ownerId: 'owner' }),
            buildReadableMaterialsWhere: vi.fn().mockReturnValue({}),
          },
        },
        { provide: SyncnotesSemanticSearchService, useValue: { computeSemanticScores } },
      ],
    }).compile();

    await moduleRef
      .get(SyncnotesService)
      .consultNotes({ question: 'ruta corta' }, { actorId: 'owner' });

    expect(computeSemanticScores).toHaveBeenCalledWith('ruta corta', [{ versions: [] }]);
  });
});
