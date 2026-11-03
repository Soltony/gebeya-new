import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { Public } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import { ShopperAccess } from '#modules/authorization/presentation/authorization.decorators.js';
import {
  Shopper,
  type ShopperContext,
} from '#modules/storefront/presentation/shopper.decorator.js';
import {
  ApplicantService,
  type ApplicantFile,
  type ApplicantState,
  type PublicForm,
} from '../application/applicant.service.js';
import type { SignInDetails } from '../application/onboarding.ports.js';
import {
  SaveDraftSchema,
  SubmitSchema,
  UploadFileSchema,
  type SaveDraftBody,
  type SubmitBody,
  type UploadFileBody,
} from './onboarding.schemas.js';

/**
 * Merchant self-registration in the web shop ("Sell on Gebeya", relayed by the
 * BFF from /api/store/merchant-application/*). The form is public; the
 * application belongs to the phone a shopper session verified by a one-time
 * code, and every read and write is scoped to it.
 */
@ApiTags('Merchant self-registration (web shop)')
@ApiStandardErrors()
@Controller({ path: 'storefront/merchant-application', version: '1' })
export class MerchantApplicationController extends BaseController {
  constructor(private readonly applicants: ApplicantService) {
    super();
  }

  @Get('form')
  @Public()
  @ApiOperation({
    summary: 'The application form, its choices and the requirements applicants see',
  })
  @ApiEnvelope(200, 'The form')
  async form(): Promise<ApiResult<PublicForm>> {
    return this.ok(await this.applicants.form());
  }

  @Get()
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: "The phone's latest application and whether a new one can start" })
  @ApiEnvelope(200, '{ application, canApply, reapplyFrom }')
  async state(@Shopper() shopper: ShopperContext): Promise<ApiResult<ApplicantState>> {
    return this.ok(await this.applicants.state(shopper.phone));
  }

  @Put()
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'Save the answers (starts a draft when none is open)' })
  @ApiZodBody(SaveDraftSchema)
  @ApiEnvelope(200, '{ application, canApply, reapplyFrom }')
  async save(
    @Shopper() shopper: ShopperContext,
    @Body(zod(SaveDraftSchema)) body: SaveDraftBody,
  ): Promise<ApiResult<ApplicantState>> {
    return this.ok(await this.applicants.saveDraft(shopper.phone, body.answers));
  }

  @Post('files')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'Upload a document or photo for one question (base64)' })
  @ApiZodBody(UploadFileSchema)
  @ApiEnvelope(201, 'The file')
  async upload(
    @Shopper() shopper: ShopperContext,
    @Body(zod(UploadFileSchema)) body: UploadFileBody,
  ): Promise<ApiResult<ApplicantFile>> {
    return this.ok(await this.applicants.uploadFile(shopper.phone, body));
  }

  @Get('files/:fileId')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'One of the files of the application (download)' })
  @ApiEnvelope(200, '{ filename, contentType, content, size }')
  async file(
    @Shopper() shopper: ShopperContext,
    @Param('fileId', zod(EntityIdSchema)) fileId: string,
  ): Promise<ApiResult<{ filename: string; contentType: string; content: string; size: number }>> {
    const { file, content } = await this.applicants.file(shopper.phone, fileId);
    return this.ok({
      filename: file.fileName,
      contentType: file.contentType,
      content: content.toString('base64'),
      size: content.length,
    });
  }

  @Delete('files/:fileId')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'Remove a file (while the application can be changed)' })
  @ApiEnvelope(200, 'Removed')
  async removeFile(
    @Shopper() shopper: ShopperContext,
    @Param('fileId', zod(EntityIdSchema)) fileId: string,
  ): Promise<ApiResult<null>> {
    await this.applicants.deleteFile(shopper.phone, fileId);
    return this.empty('File removed.');
  }

  @Post('submit')
  @HttpCode(200)
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'Submit: every answer is checked and the criteria in force evaluated' })
  @ApiZodBody(SubmitSchema)
  @ApiEnvelope(200, '{ application, canApply, reapplyFrom }')
  async submit(
    @Shopper() shopper: ShopperContext,
    @Body(zod(SubmitSchema)) body: SubmitBody,
  ): Promise<ApiResult<ApplicantState>> {
    return this.ok(await this.applicants.submit(shopper.phone, body));
  }

  @Post('withdraw')
  @HttpCode(200)
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'Withdraw the open application' })
  @ApiEnvelope(200, '{ application, canApply, reapplyFrom }')
  async withdraw(@Shopper() shopper: ShopperContext): Promise<ApiResult<ApplicantState>> {
    return this.ok(await this.applicants.withdraw(shopper.phone));
  }

  @Post('test-sign-in')
  @HttpCode(200)
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({
    summary:
      'Development SMS bypass only: the approved application’s sign-in details (a new temporary password), shown instead of the SMS',
  })
  @ApiEnvelope(200, '{ phoneNumber, email, password }')
  async testSignIn(@Shopper() shopper: ShopperContext): Promise<ApiResult<SignInDetails>> {
    return this.ok(await this.applicants.testSignIn(shopper.phone));
  }
}
