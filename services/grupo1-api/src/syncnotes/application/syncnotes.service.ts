import { Inject, Injectable, Optional } from '@nestjs/common';
import { HealthStatus } from '../../common/constants/http.constants.js';
import { SyncnotesHealthDefaults } from '../syncnotes.constants.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import {
  ConsultationRequestDto,
  ConsultationResponseDto,
} from '../presentation/dto/consultation.dto.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from '../presentation/dto/import-material.dto.js';
import {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
} from '../presentation/dto/list-materials.dto.js';
import {
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailResponseDto,
} from '../presentation/dto/material-content.dto.js';
import { OperationStatusDto } from '../presentation/dto/operation-status.dto.js';
import {
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from '../presentation/dto/retire-material.dto.js';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import {
  SyncnotesRetentionCleanupService,
  type SyncnotesCleanupOptions,
  type SyncnotesCleanupReport,
} from '../infrastructure/syncnotes-retention-cleanup.service.js';
import { SyncnotesDomainEventPublisherService } from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerifierPort,
} from '../../common/confirmation/confirmation-verifier.port.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';
import { SyncnotesImportService } from './syncnotes-import.service.js';
import { SyncnotesQueryService } from './syncnotes-query.service.js';
import { SyncnotesSemanticSearchService } from './syncnotes-semantic-search.service.js';
import { SyncnotesRetirementService } from './syncnotes-retirement.service.js';

/**
 * Facade coordinating SyncNotes import, query, consultation, status, and retirement workflows.
 */
@Injectable()
export class SyncnotesService {
  private readonly access: MaterialAccessService;
  private readonly clock: SyncnotesClock;
  private readonly retentionCleanup: SyncnotesRetentionCleanupService;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;
  private readonly repository: SyncnotesRepository;
  private readonly importService: SyncnotesImportService;
  private readonly queryService: SyncnotesQueryService;
  private readonly retirementService: SyncnotesRetirementService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly importWorker: SyncnotesImportWorker,
    @Optional()
    materialAccess?: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    retentionCleanup?: SyncnotesRetentionCleanupService,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
    @Optional()
    @Inject(CONFIRMATION_VERIFIER_PORT)
    confirmationVerifier?: ConfirmationVerifierPort,
    @Optional()
    semanticSearch?: SyncnotesSemanticSearchService,
  ) {
    this.access =
      materialAccess ??
      new MaterialAccessService(new MaterialAccessRepository(this.prisma));
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.retentionCleanup =
      retentionCleanup ??
      new SyncnotesRetentionCleanupService(this.prisma, this.clock);
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
    this.repository = new SyncnotesRepository(this.prisma);
    this.retirementService = new SyncnotesRetirementService(
      this.repository,
      this.access,
      this.clock,
      this.eventPublisher,
      confirmationVerifier,
    );
    this.importService = new SyncnotesImportService(
      this.repository,
      this.importWorker,
      this.access,
      this.clock,
      this.retirementService,
    );
    this.queryService = new SyncnotesQueryService(
      this.repository,
      this.access,
      semanticSearch,
    );
    this.retentionCleanup.registerInMemoryPruner((now, dryRun) =>
      this.retirementService.pruneExpiredIdempotencyRecords(now, dryRun),
    );
  }

  async cleanupExpiredArtifacts(
    options?: SyncnotesCleanupOptions,
  ): Promise<SyncnotesCleanupReport> {
    return this.retentionCleanup.runCleanup(options);
  }

  getHealth() {
    return {
      status: HealthStatus.OK,
      service:
        process.env.SYNCNOTES_SERVICE_NAME ??
        SyncnotesHealthDefaults.SERVICE_NAME,
      module: SyncnotesHealthDefaults.MODULE,
    };
  }

  async importMaterial(
    dto: ImportMaterialDto,
    options?: {
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
      authorizationHeader?: string | string[];
      headerActorId?: string;
    },
  ): Promise<ImportMaterialAcceptedDto> {
    return this.importService.importMaterial(dto, options);
  }

  async listMaterials(
    query?: ListMaterialsQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ListMaterialsResponseDto> {
    return this.queryService.listMaterials(query, requester);
  }

  async getMaterialDetail(
    materialId: string,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<MaterialDetailResponseDto> {
    return this.queryService.getMaterialDetail(materialId, requester);
  }

  async getMaterialContent(
    materialId: string,
    query?: MaterialContentQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<MaterialContentResponseDto> {
    return this.queryService.getMaterialContent(materialId, query, requester);
  }

  async consultNotes(
    dto?: ConsultationRequestDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ConsultationResponseDto> {
    return this.queryService.consultNotes(dto, requester);
  }

  async getOperationStatus(
    operationId: string,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<OperationStatusDto> {
    return this.queryService.getOperationStatus(operationId, requester);
  }

  async retireMaterial(
    materialId: string,
    query?: RetireMaterialQueryDto,
    options?: {
      requester?: string | SyncnotesActorIdentityInput;
      confirmationId?: string | string[];
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
    },
  ): Promise<RetireMaterialResponseDto> {
    return this.retirementService.retireMaterial(materialId, query, options);
  }
}
