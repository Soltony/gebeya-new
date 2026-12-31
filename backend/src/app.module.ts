import { Module, RequestMethod, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG, AppConfigModule } from '#config/config.module.js';
import { CoreModule } from '#core/core.module.js';
import { MailModule } from '#core/infrastructure/mail/mail.module.js';
import { KeyValueThrottlerStorage } from '#core/infrastructure/rate-limit/kv-throttler.storage.js';
import { isAuthRateLimited } from '#core/presentation/decorators/rate-limit.decorators.js';
import { GlobalExceptionFilter } from '#core/presentation/filters/global-exception.filter.js';
import { AppThrottlerGuard } from '#core/presentation/guards/app-throttler.guard.js';
import { AuditInterceptor } from '#core/presentation/interceptors/audit.interceptor.js';
import { HttpMetricsInterceptor } from '#core/presentation/interceptors/http-metrics.interceptor.js';
import { IdempotencyInterceptor } from '#core/presentation/interceptors/idempotency.interceptor.js';
import { ResponseEnvelopeInterceptor } from '#core/presentation/interceptors/response-envelope.interceptor.js';
import { CorrelationIdMiddleware } from '#core/presentation/middleware/correlation-id.middleware.js';
import { PayloadDecryptionMiddleware } from '#core/presentation/middleware/payload-decryption.middleware.js';
import { ServiceAuthMiddleware } from '#core/presentation/middleware/service-auth.middleware.js';
import { ApprovalsModule } from '#modules/approvals/approvals.module.js';
import { AuditModule } from '#modules/audit/audit.module.js';
import { AuthModule } from '#modules/auth/auth.module.js';
import { JwtAuthGuard } from '#modules/auth/presentation/jwt-auth.guard.js';
import { SessionModule } from '#modules/auth/session.module.js';
import { AuthorizationModule } from '#modules/authorization/authorization.module.js';
import { ComplianceModule } from '#modules/compliance/compliance.module.js';
import { PermissionsGuard } from '#modules/authorization/presentation/permissions.guard.js';
import { HealthModule } from '#modules/health/health.module.js';
import { CoreBankingModule } from '#modules/integrations/core-banking/core-banking.module.js';
import { NotificationsModule } from '#modules/notifications/notifications.module.js';
import { OptionsModule } from '#modules/options/options.module.js';
import { ReferenceDataModule } from '#modules/reference-data/reference-data.module.js';
import { RolesModule } from '#modules/roles/roles.module.js';
import { SettingsModule } from '#modules/settings/settings.module.js';
import { DocumentsModule } from '#modules/documents/documents.module.js';
import { UsersModule } from '#modules/users/users.module.js';
import { GebeyaCoreModule } from '#modules/gebeya-core/gebeya-core.module.js';
import { SmsModule } from '#modules/sms/sms.module.js';
import { ChangeRequestsModule } from '#modules/change-requests/change-requests.module.js';
import { OrganizationModule } from '#modules/organization/organization.module.js';
import { LendingConfigModule } from '#modules/lending-config/lending-config.module.js';
import { ScoringModule } from '#modules/scoring/scoring.module.js';
import { BorrowerAuthModule } from '#modules/borrower-auth/borrower-auth.module.js';
import { RepaymentsModule } from '#modules/repayments/repayments.module.js';
import { LoansModule } from '#modules/loans/loans.module.js';
import { BorrowersModule } from '#modules/borrowers/borrowers.module.js';
import { CbsNplModule } from '#modules/cbs-npl/cbs-npl.module.js';
import { ReversalsModule } from '#modules/reversals/reversals.module.js';
import { MarketplaceModule } from '#modules/marketplace/marketplace.module.js';
import { NibPushModule } from '#modules/nib-push/nib-push.module.js';
import { YagoutCheckoutModule } from '#modules/yagout-checkout/yagout-checkout.module.js';
import { TelegramModule } from '#modules/telegram/telegram.module.js';
import { StorefrontModule } from '#modules/storefront/storefront.module.js';
import { PointsModule } from '#modules/points/points.module.js';
import { ReferralsModule } from '#modules/referrals/referrals.module.js';
import { MerchantOnboardingModule } from '#modules/merchant-onboarding/merchant-onboarding.module.js';
import { DiscountSettlementsModule } from '#modules/discount-settlements/discount-settlements.module.js';
import { MerchantPayoutsModule } from '#modules/merchant-payouts/merchant-payouts.module.js';
import { DataFixesModule } from '#modules/data-fixes/data-fixes.module.js';
import { ReportsModule } from '#modules/reports/reports.module.js';
import { AccessControlModule } from '#modules/access-control/access-control.module.js';

/**
 * Request pipeline (in order):
 *   middleware   CorrelationId → ServiceAuth (BFF HMAC) → PayloadDecryption
 *   guards       RateLimit → JwtAuth → Permissions (RBAC/ABAC, default-deny)
 *   interceptors Metrics → ResponseEnvelope (+encryption) → Audit → Idempotency
 *   pipes        Zod validation on body / params / query
 *   filter       GlobalExceptionFilter (standard error envelope, +encryption)
 */
@Module({
  imports: [
    AppConfigModule,
    CoreModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG, KeyValueThrottlerStorage],
      useFactory: (config: AppConfig, storage: KeyValueThrottlerStorage) => ({
        storage,
        throttlers: [
          {
            name: 'default',
            ttl: config.security.rateLimit.ttlSeconds * 1000,
            limit: config.security.rateLimit.max,
          },
          {
            name: 'auth',
            ttl: config.security.authRateLimit.ttlSeconds * 1000,
            limit: config.security.authRateLimit.max,
            blockDuration: config.security.authRateLimit.ttlSeconds * 1000,
            skipIf: (context) => !isAuthRateLimited(context),
          },
        ],
      }),
    }),
    SettingsModule,
    MailModule,
    AuditModule,
    AuthorizationModule,
    SessionModule,
    NotificationsModule,
    ApprovalsModule,
    UsersModule,
    RolesModule,
    AuthModule,
    ReferenceDataModule,
    OptionsModule,
    ComplianceModule,
    DocumentsModule,
    CoreBankingModule,
    HealthModule,
    // ── Gebeya business modules ──
    GebeyaCoreModule,
    SmsModule,
    ChangeRequestsModule,
    OrganizationModule,
    LendingConfigModule,
    ScoringModule,
    BorrowerAuthModule,
    RepaymentsModule,
    LoansModule,
    BorrowersModule,
    CbsNplModule,
    ReversalsModule,
    MarketplaceModule,
    NibPushModule,
    YagoutCheckoutModule,
    TelegramModule,
    StorefrontModule,
    PointsModule,
    ReferralsModule,
    MerchantOnboardingModule,
    DiscountSettlementsModule,
    MerchantPayoutsModule,
    DataFixesModule,
    ReportsModule,
    AccessControlModule,
    // appcore:modules (feature generator inserts new modules above this line)
  ],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(CorrelationIdMiddleware, ServiceAuthMiddleware, PayloadDecryptionMiddleware)
      .forRoutes({ path: '*path', method: RequestMethod.ALL });
  }
}
