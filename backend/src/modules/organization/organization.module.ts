import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { ORGANIZATION_STORE } from './application/organization.ports.js';
import {
  BranchUseCases,
  DistrictUseCases,
  StockLocationUseCases,
} from './application/organization.use-cases.js';
import { MerchantLocationChangeHandler } from './infrastructure/merchant-location.change-handler.js';
import { PrismaOrganizationStore } from './infrastructure/prisma-organization.store.js';
import {
  DistrictsController,
  StockLocationsController,
} from './presentation/organization.controller.js';

/** Districts, branches and stock locations. */
@Module({
  controllers: [DistrictsController, StockLocationsController],
  providers: [
    { provide: ORGANIZATION_STORE, useClass: PrismaOrganizationStore },
    DistrictUseCases,
    BranchUseCases,
    StockLocationUseCases,
    MerchantLocationChangeHandler,
  ],
})
export class OrganizationModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly locations: MerchantLocationChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.locations);
  }
}
