import { vi } from 'vitest';
import { ResourceCatalogWarning } from '../resource-catalog.constants.js';
import type { PersistedInstitutionalResourceRecord } from '../domain/academic-resource.types.js';
import { AcademicResourcesService } from './academic-resources.service.js';
import type { AcademicResourceRepositoryPort } from './ports/academic-resource-repository.port.js';

function buildResource(
  overrides: Partial<PersistedInstitutionalResourceRecord> = {},
): PersistedInstitutionalResourceRecord {
  return {
    id: '00000000-0000-4000-8000-000000000112',
    externalId: null,
    resourceType: 'STUDY_ROOM',
    name: 'Sala de Estudio Histórica',
    campus: 'Guayana',
    location: 'Módulo C, Nivel 1',
    capacity: 6,
    capabilities: ['wifi'],
    conditions: ['Confirmar presencialmente.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: '00000000-0000-4000-8000-000000000105',
    sourceTitle: 'Guía referencial',
    validationScope: 'project_review',
    reviewedAt: new Date('2025-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: new Date('2025-01-01T00:00:00.000Z'),
    validUntil: new Date('2025-12-31T00:00:00.000Z'),
    status: 'REQUIRES_CONFIRMATION',
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    source: {
      id: '00000000-0000-4000-8000-000000000105',
      documentId: 'fixture-library-manual-001',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    },
    availability: [
      {
        id: '00000000-0000-4000-8000-000000000113',
        dayOfWeek: 4,
        opensAt: new Date('1970-01-01T08:00:00.000Z'),
        closesAt: new Date('1970-01-01T12:00:00.000Z'),
        timeZone: 'America/Caracas',
        validFrom: new Date('2025-01-01T00:00:00.000Z'),
        validUntil: new Date('2025-12-31T00:00:00.000Z'),
        extraordinaryWarning: true,
        status: 'ACTIVE',
        source: null,
      },
    ],
    ...overrides,
  };
}

describe('AcademicResourcesService', () => {
  it('should emit expiry and on-site confirmation warnings when an expired resource is returned', async () => {
    const repository: AcademicResourceRepositoryPort = {
      findResources: vi.fn().mockResolvedValue({
        items: [buildResource()],
        hasMore: false,
      }),
    };
    const fixedClock = () => new Date('2026-01-01T12:00:00.000Z');
    const service = new AcademicResourcesService(repository, fixedClock);

    const response = await service.listResources({}, 'req-sa14-001');

    expect(response.data.items).toHaveLength(1);
    expect(response.data.items[0]?.weeklyWindows).toEqual([]);
    expect(response.data.items[0]?.requiresOnSiteConfirmation).toBe(true);
    expect(response.meta.warnings).toContain(
      ResourceCatalogWarning.EXPIRED_RESOURCE,
    );
  });

  it('should omit expiry warning and keep on-site confirmation when resource is valid', async () => {
    const repository: AcademicResourceRepositoryPort = {
      findResources: vi.fn().mockResolvedValue({
        items: [
          buildResource({
            validUntil: new Date('2026-12-26T00:00:00.000Z'),
            availability: [
              {
                id: 'slot-1',
                dayOfWeek: 4,
                opensAt: new Date('1970-01-01T08:00:00.000Z'),
                closesAt: new Date('1970-01-01T12:00:00.000Z'),
                timeZone: 'America/Caracas',
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: new Date('2026-12-26T00:00:00.000Z'),
                extraordinaryWarning: false,
                status: 'ACTIVE',
                source: null,
              },
            ],
          }),
        ],
        hasMore: false,
      }),
    };
    const fixedClock = () => new Date('2026-12-27T02:00:00.000Z');
    const service = new AcademicResourcesService(repository, fixedClock);

    const response = await service.listResources({}, 'req-sa14-002');

    expect(response.data.items).toHaveLength(1);
    expect(response.data.items[0]?.weeklyWindows).toHaveLength(1);
    expect(response.data.items[0]?.requiresOnSiteConfirmation).toBe(true);
    expect(response.meta.warnings).not.toContain(
      ResourceCatalogWarning.EXPIRED_RESOURCE,
    );
  });
});
