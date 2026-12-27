import { Module } from '@nestjs/common';
import { DelegatedIdentityService } from '../auth/application/delegated-identity.service.js';
import { G1CatalogExecutorService } from './application/g1-catalog-executor.service.js';
import { G1HttpAdapter } from './infrastructure/g1-http.adapter.js';

/** NestJS module providing the closed Grupo 1 operations catalog and HTTP adapter. */
@Module({
  providers: [DelegatedIdentityService, G1HttpAdapter, G1CatalogExecutorService],
  exports: [G1HttpAdapter, G1CatalogExecutorService],
})
export class G1CatalogModule {}
