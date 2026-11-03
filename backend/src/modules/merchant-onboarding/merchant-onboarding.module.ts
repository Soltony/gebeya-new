import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { ApplicantService } from './application/applicant.service.js';
import { ApplicationDecisions } from './application/application-decisions.service.js';
import {
  APPLICANT_NOTIFIER,
  APPLICATION_STORE,
  FACT_LOOKUP,
  MERCHANT_PROVISIONER,
  OPTION_RESOLVER,
  POLICY_STORE,
} from './application/onboarding.ports.js';
import { RegistrationPolicyService } from './application/registration-policy.service.js';
import { ReviewService } from './application/review.service.js';
import { TestSignIn } from './application/test-sign-in.service.js';
import { MerchantOnboardingChangeHandler } from './infrastructure/onboarding.change-handler.js';
import { PrismaFactLookup } from './infrastructure/prisma-fact-lookup.js';
import { PrismaMerchantProvisioner } from './infrastructure/prisma-merchant-provisioner.js';
import {
  PrismaApplicationStore,
  PrismaPolicyStore,
} from './infrastructure/prisma-onboarding.store.js';
import { PrismaOptionResolver } from './infrastructure/prisma-option-resolver.js';
import { SmsApplicantNotifier } from './infrastructure/sms-applicant.notifier.js';
import { MerchantApplicationController } from './presentation/merchant-application.controller.js';
import { MerchantOnboardingController } from './presentation/merchant-onboarding.controller.js';

/**
 * Merchant self-registration: the registration policy administrators build
 * (form, criteria, decision settings; versioned, changed through Merchants
 * approvals), the applications merchants submit from the web shop, their
 * evaluation, review and approval into a merchant with its user.
 */
@Module({
  controllers: [MerchantApplicationController, MerchantOnboardingController],
  providers: [
    { provide: POLICY_STORE, useClass: PrismaPolicyStore },
    { provide: APPLICATION_STORE, useClass: PrismaApplicationStore },
    { provide: FACT_LOOKUP, useClass: PrismaFactLookup },
    { provide: OPTION_RESOLVER, useClass: PrismaOptionResolver },
    { provide: MERCHANT_PROVISIONER, useClass: PrismaMerchantProvisioner },
    { provide: APPLICANT_NOTIFIER, useClass: SmsApplicantNotifier },
    RegistrationPolicyService,
    ApplicationDecisions,
    TestSignIn,
    ApplicantService,
    ReviewService,
    MerchantOnboardingChangeHandler,
  ],
})
export class MerchantOnboardingModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly changes: MerchantOnboardingChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.changes);
  }
}
