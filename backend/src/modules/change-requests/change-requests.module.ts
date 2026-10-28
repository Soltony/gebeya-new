import { Global, Module } from '@nestjs/common';
import { CHANGE_REQUESTS } from '#modules/gebeya-core/application/change-request.port.js';
import {
  CHANGE_HANDLERS,
  CHANGE_REQUEST_FILES,
  CHANGE_REQUEST_STORE,
} from './application/change-request.ports.js';
import {
  ChangeRequestQueries,
  ChangeRequestSubmitterService,
  DecideChangeRequestUseCase,
  InMemoryChangeHandlerRegistry,
  SubmitChangeRequestUseCase,
} from './application/change-request.use-cases.js';
import { PrismaChangeRequestFiles } from './infrastructure/prisma-change-request-files.js';
import { PrismaChangeRequestStore } from './infrastructure/prisma-change-request.store.js';
import { ChangeRequestsController } from './presentation/change-requests.controller.js';

/**
 * Gebeya maker–checker on the PendingChange table. Global: every business module
 * submits changes (CHANGE_REQUESTS) and registers the handlers that apply them
 * (CHANGE_HANDLERS) in its onModuleInit. Files of uploads are kept apart from the
 * payloads (CHANGE_REQUEST_FILES).
 */
@Global()
@Module({
  controllers: [ChangeRequestsController],
  providers: [
    { provide: CHANGE_REQUEST_STORE, useClass: PrismaChangeRequestStore },
    { provide: CHANGE_REQUEST_FILES, useClass: PrismaChangeRequestFiles },
    { provide: CHANGE_HANDLERS, useValue: new InMemoryChangeHandlerRegistry() },
    { provide: CHANGE_REQUESTS, useClass: ChangeRequestSubmitterService },
    SubmitChangeRequestUseCase,
    DecideChangeRequestUseCase,
    ChangeRequestQueries,
  ],
  exports: [CHANGE_REQUESTS, CHANGE_HANDLERS, CHANGE_REQUEST_FILES],
})
export class ChangeRequestsModule {}
