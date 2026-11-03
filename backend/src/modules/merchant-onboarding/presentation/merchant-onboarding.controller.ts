import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import { RequirePermissions } from '#modules/authorization/presentation/authorization.decorators.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import type { SignInDetails } from '../application/onboarding.ports.js';
import { RegistrationPolicyService } from '../application/registration-policy.service.js';
import { ReviewService, type ApplicationDetail } from '../application/review.service.js';
import {
  ApplicationListQuery,
  ApproveSchema,
  DeclineSchema,
  NoteSchema,
  PolicyChangeSchema,
  PolicyVersionParam,
  RequestInfoSchema,
  type ApplicationListQueryDto,
  type ApproveBody,
  type DeclineBody,
  type NoteBody,
  type PolicyChangeBody,
  type RequestInfoBody,
} from './onboarding.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * Staff side of merchant self-registration: the registration form and
 * criteria (merchant-registration flags; changes go through Merchants
 * approvals) and the applications (merchant-applications flags; branch staff
 * see their branch's).
 */
@ApiTags('Merchant self-registration (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'merchant-onboarding', version: '1' })
export class MerchantOnboardingController extends BaseController {
  constructor(
    private readonly policies: RegistrationPolicyService,
    private readonly reviews: ReviewService,
  ) {
    super();
  }

  // ── Form and criteria ─────────────────────────────────────────────────────

  @Get('policy')
  @RequirePermissions('merchant-registration:read')
  @ApiOperation({
    summary:
      'The form and criteria in force, a change waiting for approval and the builder’s lists',
  })
  @ApiEnvelope(200, '{ current, pending, options }')
  async policy(): R {
    const [current, pending, options] = await Promise.all([
      this.policies.current(),
      this.policies.pendingChange(),
      this.policies.builderOptions(),
    ]);
    return this.ok({ current, pending, options });
  }

  @Put('policy')
  @RequirePermissions('merchant-registration:update')
  @ApiOperation({ summary: 'Submit a new version of the form and criteria for approval' })
  @ApiZodBody(PolicyChangeSchema)
  @ApiEnvelope(200, 'The submitted change { id }')
  async changePolicy(
    @Actor() actor: GebeyaActor,
    @Body(zod(PolicyChangeSchema)) body: PolicyChangeBody,
  ): R<{ id: string }> {
    return this.ok(
      await this.policies.submitChange(actor, body),
      'Submitted for approval. The change takes effect once a checker approves it.',
    );
  }

  @Get('policy/versions')
  @RequirePermissions('merchant-registration:read')
  @ApiOperation({ summary: 'Published versions, newest first' })
  @ApiEnvelope(200, 'Versions')
  async versions(): R {
    return this.ok(await this.policies.history());
  }

  @Get('policy/versions/:version')
  @RequirePermissions('merchant-registration:read')
  @ApiOperation({ summary: 'One published version' })
  @ApiEnvelope(200, 'The version')
  async version(@Param('version', zod(PolicyVersionParam)) version: number): R {
    const found = await this.policies.version(version);
    if (!found) throw notFound('Version not found.');
    return this.ok(found);
  }

  // ── Applications ──────────────────────────────────────────────────────────

  @Get('applications')
  @RequirePermissions('merchant-applications:read')
  @ApiOperation({
    summary: 'Applications (submitted ones unless ?status=DRAFT), with counts per status',
  })
  @ApiEnvelope(200, '{ items, total, page, pageSize, counts }')
  async list(
    @Actor() actor: GebeyaActor,
    @Query(zod(ApplicationListQuery)) query: ApplicationListQueryDto,
  ): R {
    return this.ok(await this.reviews.list(actor, query));
  }

  @Get('applications/:id')
  @RequirePermissions('merchant-applications:read')
  @ApiOperation({
    summary: 'One application: answers, files, evaluation, history and what can be done',
  })
  @ApiEnvelope(200, 'The application')
  async detail(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<ApplicationDetail> {
    return this.ok(await this.reviews.detail(actor, id));
  }

  @Get('applications/:id/files/:fileId')
  @RequirePermissions('merchant-applications:read')
  @ApiOperation({ summary: 'A document or photo of the application (download)' })
  @ApiEnvelope(200, '{ filename, contentType, content, size }')
  async file(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Param('fileId', zod(EntityIdSchema)) fileId: string,
  ): R<{ filename: string; contentType: string; content: string; size: number }> {
    const { file, content } = await this.reviews.file(actor, id, fileId);
    return this.ok({
      filename: file.fileName,
      contentType: file.contentType,
      content: content.toString('base64'),
      size: content.length,
    });
  }

  @Post('applications/:id/request-info')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({ summary: 'Ask the applicant to change answers or documents (SMS)' })
  @ApiZodBody(RequestInfoSchema)
  @ApiEnvelope(200, 'The application')
  async requestInfo(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(RequestInfoSchema)) body: RequestInfoBody,
  ): R<ApplicationDetail> {
    return this.ok(await this.reviews.requestInfo(actor, id, body));
  }

  @Post('applications/:id/decline')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({ summary: 'Decline, with the reason the applicant reads (SMS)' })
  @ApiZodBody(DeclineSchema)
  @ApiEnvelope(200, 'The application')
  async decline(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(DeclineSchema)) body: DeclineBody,
  ): R<ApplicationDetail> {
    return this.ok(await this.reviews.decline(actor, id, body));
  }

  @Post('applications/:id/approve')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({
    summary:
      'Approve: to Merchants approvals for a second person (dual control), else the merchant is created now',
  })
  @ApiZodBody(ApproveSchema)
  @ApiEnvelope(200, 'The application')
  async approve(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(ApproveSchema)) body: ApproveBody,
  ): R<ApplicationDetail> {
    const { note, ...overrides } = body;
    return this.ok(
      await this.reviews.approve(actor, id, {
        note,
        overrides: Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)),
      }),
    );
  }

  @Post('applications/:id/reevaluate')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({ summary: 'Evaluate again with the criteria in force and fresh facts' })
  @ApiEnvelope(200, 'The application')
  async reevaluate(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<ApplicationDetail> {
    return this.ok(await this.reviews.reevaluate(actor, id));
  }

  @Post('applications/:id/test-sign-in')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({
    summary:
      'Development SMS bypass only: a new temporary password for the merchant user of an approved application, shown instead of the SMS',
  })
  @ApiEnvelope(200, '{ phoneNumber, email, password }')
  async testSignIn(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<SignInDetails> {
    return this.ok(await this.reviews.testSignIn(actor, id));
  }

  @Post('applications/:id/notes')
  @HttpCode(200)
  @RequirePermissions('merchant-applications:update')
  @ApiOperation({ summary: 'Add an internal note to the history' })
  @ApiZodBody(NoteSchema)
  @ApiEnvelope(200, 'The application')
  async note(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(NoteSchema)) body: NoteBody,
  ): R<ApplicationDetail> {
    return this.ok(await this.reviews.note(actor, id, body));
  }
}
