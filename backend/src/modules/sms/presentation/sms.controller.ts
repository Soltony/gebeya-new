import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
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
import { badRequest } from '#modules/gebeya-core/application/gebeya-error.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  SendSmsUseCases,
  SmsCampaignUseCases,
  SmsQueryUseCases,
  SmsTemplateUseCases,
} from '../application/sms.use-cases.js';

const text = z.string().trim();

const CreateTemplateSchema = z.object({
  name: text.min(1).max(200),
  content: z.string().min(1),
  description: z.string().optional(),
});
const UpdateTemplateSchema = z.object({
  name: text.min(1).max(200).optional(),
  content: z.string().min(1).optional(),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
});

const CriteriaSchema = z.object({
  productIds: z.array(z.string()).optional(),
  providerIds: z.array(z.string()).optional(),
  loanAgeFrom: z.number().optional(),
  loanAgeTo: z.number().optional(),
  overdueFrom: z.number().optional(),
  overdueTo: z.number().optional(),
  repaymentStatus: z.enum(['Paid', 'Unpaid']).optional(),
  customDateField: z.enum(['disbursedDate', 'dueDate']).optional(),
  customDateFrom: z.string().optional(),
  customDateTo: z.string().optional(),
});

const CreateCampaignSchema = z.object({
  name: text.min(1).max(200),
  templateId: z.string().optional(),
  targetCriteria: CriteriaSchema,
  customMessage: z.string().optional(),
  scheduleType: z.enum(['IMMEDIATE', 'SCHEDULED']),
  scheduledAt: z.coerce.date().optional(),
});

const CampaignActionSchema = z.object({ action: z.enum(['cancel', 'process']) });
const BulkResendSchema = z.object({
  action: z.literal('resend-bulk'),
  smsLogIds: z.array(EntityIdSchema).max(1000),
});
const PreviewSchema = z.object({
  templateContent: z.string().optional(),
  loanId: z.string().optional(),
});
const SendSchema = z.object({
  loanId: z.string().optional(),
  templateId: z.string().optional(),
  customMessage: z.string().optional(),
  recipientPhone: z.string().optional(),
  recipientName: z.string().optional(),
  messageContent: z.string().optional(),
});

const LogsQuerySchema = z.object({
  status: z.enum(['PENDING', 'SENT', 'DELIVERED', 'FAILED']).optional(),
  campaignId: z.string().optional(),
  productId: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});
const CampaignsQuerySchema = z.object({
  status: z.enum(['DRAFT', 'SCHEDULED', 'PROCESSING', 'COMPLETED', 'CANCELLED']).optional(),
});

/** SMS management (gebeya/src/app/api/sms/*). Module key: `sms-management`. */
@ApiTags('SMS management')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'sms', version: '1' })
export class SmsController extends BaseController {
  constructor(
    private readonly templates: SmsTemplateUseCases,
    private readonly sending: SendSmsUseCases,
    private readonly campaigns: SmsCampaignUseCases,
    private readonly queries: SmsQueryUseCases,
  ) {
    super();
  }

  // ── Templates ──────────────────────────────────────────────────────────────

  @Get('templates')
  @RequirePermissions('sms-management:read')
  @ApiOperation({ summary: 'SMS templates' })
  @ApiEnvelope(200, 'Templates')
  async listTemplates(): Promise<ApiResult<unknown>> {
    return this.ok(await this.templates.list());
  }

  @Post('templates')
  @RequirePermissions('sms-management:create')
  @ApiZodBody(CreateTemplateSchema)
  @ApiEnvelope(201, 'Created template')
  async createTemplate(
    @Actor() actor: GebeyaActor,
    @Body(zod(CreateTemplateSchema)) body: z.infer<typeof CreateTemplateSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.templates.create(actor.id, body));
  }

  @Get('templates/:id')
  @RequirePermissions('sms-management:read')
  @ApiEnvelope(200, 'Template')
  async getTemplate(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.templates.get(id));
  }

  @Patch('templates/:id')
  @RequirePermissions('sms-management:update')
  @ApiZodBody(UpdateTemplateSchema)
  @ApiEnvelope(200, 'Updated template')
  async updateTemplate(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(UpdateTemplateSchema)) body: z.infer<typeof UpdateTemplateSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.templates.update(actor.id, id, body));
  }

  @Delete('templates/:id')
  @RequirePermissions('sms-management:delete')
  @ApiEnvelope(200, 'Deleted')
  async deleteTemplate(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.templates.remove(actor.id, id));
  }

  // ── Logs ───────────────────────────────────────────────────────────────────

  @Get('logs')
  @RequirePermissions('sms-management:read')
  @ApiOperation({ summary: 'SMS history (filtered, paginated)' })
  @ApiEnvelope(200, '{ logs, pagination }')
  async logs(
    @Query(zod(LogsQuerySchema)) query: z.infer<typeof LogsQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.logs(query));
  }

  @Post('logs')
  @HttpCode(200)
  @RequirePermissions('sms-management:update')
  @ApiZodBody(BulkResendSchema)
  @ApiEnvelope(200, '{ successful, failed, total }')
  async bulkResend(
    @Actor() actor: GebeyaActor,
    @Body(zod(BulkResendSchema)) body: z.infer<typeof BulkResendSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.sending.resendBulk(actor.id, body.smsLogIds));
  }

  @Post('logs/:id/resend')
  @HttpCode(200)
  @RequirePermissions('sms-management:update')
  @ApiEnvelope(200, '{ success, smsLogId, error? }')
  async resend(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.sending.resend(actor.id, id));
  }

  // ── Campaigns ──────────────────────────────────────────────────────────────

  @Get('campaigns')
  @RequirePermissions('sms-management:read')
  @ApiEnvelope(200, 'Campaigns')
  async listCampaigns(
    @Query(zod(CampaignsQuerySchema)) query: z.infer<typeof CampaignsQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.campaigns.list(query.status));
  }

  @Post('campaigns')
  @RequirePermissions('sms-management:create')
  @ApiZodBody(CreateCampaignSchema)
  @ApiEnvelope(201, 'Created campaign')
  async createCampaign(
    @Actor() actor: GebeyaActor,
    @Body(zod(CreateCampaignSchema)) body: z.infer<typeof CreateCampaignSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(
      await this.campaigns.create(actor.id, {
        ...body,
        targetCriteria: body.targetCriteria,
      }),
    );
  }

  @Post('campaigns/preview')
  @HttpCode(200)
  @RequirePermissions('sms-management:read')
  @ApiZodBody(CriteriaSchema)
  @ApiEnvelope(200, '{ count, preview }')
  async previewCampaign(
    @Body(zod(CriteriaSchema)) criteria: z.infer<typeof CriteriaSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.campaigns.preview(criteria));
  }

  @Get('campaigns/:id')
  @RequirePermissions('sms-management:read')
  @ApiEnvelope(200, 'Campaign with its latest 100 messages')
  async getCampaign(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.campaigns.get(id));
  }

  @Post('campaigns/:id')
  @HttpCode(200)
  @RequirePermissions('sms-management:update')
  @ApiZodBody(CampaignActionSchema)
  @ApiEnvelope(200, 'Campaign action result')
  async campaignAction(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(CampaignActionSchema)) body: z.infer<typeof CampaignActionSchema>,
  ): Promise<ApiResult<unknown>> {
    if (body.action === 'cancel') return this.ok(await this.campaigns.cancel(actor.id, id));
    this.campaigns.startProcessing(id);
    return this.ok({ success: true, message: 'Campaign processing started' });
  }

  // ── Sending & preview ──────────────────────────────────────────────────────

  @Post('preview')
  @HttpCode(200)
  @RequirePermissions('sms-management:read')
  @ApiZodBody(PreviewSchema)
  @ApiEnvelope(200, '{ preview }')
  async preview(
    @Body(zod(PreviewSchema)) body: z.infer<typeof PreviewSchema>,
  ): Promise<ApiResult<unknown>> {
    if (!body.templateContent) throw badRequest('Template content is required');
    return this.ok(await this.queries.previewMessage(body.templateContent, body.loanId));
  }

  @Post('send')
  @HttpCode(200)
  @RequirePermissions('sms-management:create')
  @ApiZodBody(SendSchema)
  @ApiEnvelope(200, '{ success, smsLogId, status, error? }')
  async send(@Body(zod(SendSchema)) body: z.infer<typeof SendSchema>): Promise<ApiResult<unknown>> {
    if (body.loanId) {
      return this.ok(
        await this.sending.sendToLoan({
          loanId: body.loanId,
          templateId: body.templateId,
          customMessage: body.customMessage,
        }),
      );
    }
    if (body.recipientPhone && body.messageContent) {
      return this.ok(
        await this.sending.sendToPhone({
          recipientPhone: body.recipientPhone,
          recipientName: body.recipientName,
          messageContent: body.messageContent,
          templateId: body.templateId,
        }),
      );
    }
    throw badRequest(
      'Invalid request. Provide either loanId or recipientPhone with messageContent.',
    );
  }

  @Get('stats')
  @RequirePermissions('sms-management:read')
  @ApiEnvelope(200, '{ total, sent, delivered, failed, pending }')
  async stats(): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.stats());
  }

  @Get('providers')
  @RequirePermissions('sms-management:read')
  @ApiEnvelope(200, 'Providers with their active products (campaign targeting)')
  async providers(): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.providers());
  }
}
