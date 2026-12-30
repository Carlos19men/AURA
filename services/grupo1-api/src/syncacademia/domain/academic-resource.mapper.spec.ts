import { ResourceCatalogWarning } from '../resource-catalog.constants.js';
import { mapPersistedResourceToItem } from './academic-resource.mapper.js';
import type { PersistedInstitutionalResourceRecord } from './academic-resource.types.js';

function buildBaseRecord(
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
    validUntil: new Date('2026-12-26T00:00:00.000Z'),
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
        validUntil: new Date('2026-12-26T00:00:00.000Z'),
        extraordinaryWarning: true,
        status: 'ACTIVE',
        source: null,
      },
    ],
    ...overrides,
  };
}

describe('mapPersistedResourceToItem', () => {
  it('should hide weekly windows and add expiry warning when resource is expired', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2026-12-25T00:00:00.000Z'),
    });
    const now = new Date('2026-12-26T12:00:00.000Z');

    const result = mapPersistedResourceToItem(record, now);

    expect(result.item.weeklyWindows).toEqual([]);
    expect(result.warnings).toContain(ResourceCatalogWarning.EXPIRED_RESOURCE);
    expect(result.item.requiresOnSiteConfirmation).toBe(true);
  });

  it('should keep resource valid without expiry warning when still today in Caracas', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2026-12-26T00:00:00.000Z'),
    });
    // 2026-12-27T02:00:00Z is 2026-12-26 22:00 in America/Caracas (UTC-4)
    const lateEveningCaracas = new Date('2026-12-27T02:00:00.000Z');

    const result = mapPersistedResourceToItem(record, lateEveningCaracas);

    expect(result.warnings).not.toContain(
      ResourceCatalogWarning.EXPIRED_RESOURCE,
    );
    expect(result.item.weeklyWindows).toHaveLength(1);
  });

  it('should exclude expired availability slots when resource itself is valid', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2027-12-31T00:00:00.000Z'),
      availability: [
        {
          id: 'slot-expired',
          dayOfWeek: 1,
          opensAt: new Date('1970-01-01T08:00:00.000Z'),
          closesAt: new Date('1970-01-01T10:00:00.000Z'),
          timeZone: 'America/Caracas',
          validFrom: new Date('2025-01-01T00:00:00.000Z'),
          validUntil: new Date('2026-12-25T00:00:00.000Z'),
          extraordinaryWarning: false,
          status: 'ACTIVE',
          source: null,
        },
        {
          id: 'slot-valid',
          dayOfWeek: 2,
          opensAt: new Date('1970-01-01T14:00:00.000Z'),
          closesAt: new Date('1970-01-01T16:00:00.000Z'),
          timeZone: 'America/Caracas',
          validFrom: new Date('2026-01-01T00:00:00.000Z'),
          validUntil: new Date('2026-12-26T00:00:00.000Z'),
          extraordinaryWarning: false,
          status: 'ACTIVE',
          source: null,
        },
      ],
    });
    const now = new Date('2026-12-26T12:00:00.000Z');

    const result = mapPersistedResourceToItem(record, now);

    expect(result.warnings).not.toContain(
      ResourceCatalogWarning.EXPIRED_RESOURCE,
    );
    expect(result.item.weeklyWindows).toHaveLength(1);
    expect(result.item.weeklyWindows[0]?.dayOfWeek).toBe(2);
  });

  it('should not add stale review warning when last review is exactly 30 days ago in Caracas', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2027-12-31T00:00:00.000Z'),
      reviewedAt: new Date('2026-11-26T14:00:00.000Z'),
    });
    // 2026-12-27T02:00:00Z is 2026-12-26 22:00 in America/Caracas (UTC-4) -> day 30
    const lateEveningCaracas = new Date('2026-12-27T02:00:00.000Z');

    const result = mapPersistedResourceToItem(record, lateEveningCaracas);

    expect(result.warnings).not.toContain(ResourceCatalogWarning.STALE_REVIEW);
  });

  it('should add stale review warning when last review is 31 days ago in Caracas', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2027-12-31T00:00:00.000Z'),
      reviewedAt: new Date('2026-11-25T14:00:00.000Z'),
    });
    // 2026-12-26 in America/Caracas -> day 31
    const now = new Date('2026-12-26T14:00:00.000Z');

    const result = mapPersistedResourceToItem(record, now);

    expect(result.warnings).toContain(ResourceCatalogWarning.STALE_REVIEW);
    expect(result.warnings).not.toContain(
      ResourceCatalogWarning.EXPIRED_RESOURCE,
    );
  });

  it('should emit both expired and stale review warnings when resource is expired and stale', () => {
    const record = buildBaseRecord({
      validUntil: new Date('2026-12-25T00:00:00.000Z'),
      reviewedAt: new Date('2026-11-25T14:00:00.000Z'),
    });
    const now = new Date('2026-12-26T14:00:00.000Z');

    const result = mapPersistedResourceToItem(record, now);

    expect(result.item.weeklyWindows).toEqual([]);
    expect(result.warnings).toContain(ResourceCatalogWarning.EXPIRED_RESOURCE);
    expect(result.warnings).toContain(ResourceCatalogWarning.STALE_REVIEW);
  });
});
