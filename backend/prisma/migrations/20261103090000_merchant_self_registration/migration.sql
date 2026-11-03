BEGIN TRY

BEGIN TRAN;

-- Merchant self-registration (modules/merchant-onboarding). New tables only:
-- nothing existing changes, so the original application is unaffected.

-- CreateTable: published versions of the registration policy (form, criteria,
-- decision settings as JSON). None until an administrator publishes one:
-- registration stays closed until then.
CREATE TABLE [dbo].[MerchantRegistrationPolicyVersion] (
    [id] NVARCHAR(1000) NOT NULL,
    [version] INT NOT NULL,
    [config] NVARCHAR(max) NOT NULL,
    [note] NVARCHAR(1000),
    [publishedAt] DATETIME2 NOT NULL CONSTRAINT [MerchantRegistrationPolicyVersion_publishedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [publishedById] NVARCHAR(1000),
    [approvedById] NVARCHAR(1000),
    CONSTRAINT [MerchantRegistrationPolicyVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [MerchantRegistrationPolicyVersion_version_key] UNIQUE NONCLUSTERED ([version])
);

-- CreateTable: applications, each tied to the phone its applicant verified.
CREATE TABLE [dbo].[MerchantApplication] (
    [id] NVARCHAR(1000) NOT NULL,
    [reference] NVARCHAR(1000) NOT NULL,
    [phone] NVARCHAR(1000) NOT NULL,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [MerchantApplication_status_df] DEFAULT 'DRAFT',
    [businessName] NVARCHAR(200),
    [contactName] NVARCHAR(200),
    [email] NVARCHAR(200),
    [branchId] NVARCHAR(1000),
    [answers] NVARCHAR(max) NOT NULL CONSTRAINT [MerchantApplication_answers_df] DEFAULT '{}',
    [policyVersion] INT,
    [evaluation] NVARCHAR(max),
    [outcome] NVARCHAR(1000),
    [score] INT,
    [applicantMessage] NVARCHAR(2000),
    [declineReasons] NVARCHAR(max),
    [requestedFields] NVARCHAR(max),
    [pendingChangeId] NVARCHAR(1000),
    [merchantId] NVARCHAR(1000),
    [userId] NVARCHAR(1000),
    [submittedAt] DATETIME2,
    [decidedAt] DATETIME2,
    [decidedById] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MerchantApplication_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [MerchantApplication_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [MerchantApplication_reference_key] UNIQUE NONCLUSTERED ([reference])
);

-- CreateTable: documents and photos uploaded with an application.
CREATE TABLE [dbo].[MerchantApplicationFile] (
    [id] NVARCHAR(1000) NOT NULL,
    [applicationId] NVARCHAR(1000) NOT NULL,
    [fieldKey] NVARCHAR(40) NOT NULL,
    [fileName] NVARCHAR(260) NOT NULL,
    [contentType] NVARCHAR(100) NOT NULL,
    [size] INT NOT NULL,
    [content] VARBINARY(max) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MerchantApplicationFile_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [MerchantApplicationFile_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable: what happened to an application (applicant, staff and system).
CREATE TABLE [dbo].[MerchantApplicationEvent] (
    [id] NVARCHAR(1000) NOT NULL,
    [applicationId] NVARCHAR(1000) NOT NULL,
    [type] NVARCHAR(40) NOT NULL,
    [actorType] NVARCHAR(16) NOT NULL,
    [actorId] NVARCHAR(1000),
    [actorName] NVARCHAR(200),
    [message] NVARCHAR(2000),
    [details] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MerchantApplicationEvent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [MerchantApplicationEvent_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplication_phone_createdAt_idx] ON [dbo].[MerchantApplication]([phone], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplication_status_submittedAt_idx] ON [dbo].[MerchantApplication]([status], [submittedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplication_branchId_status_idx] ON [dbo].[MerchantApplication]([branchId], [status]);

-- CreateIndex: one open application per phone (not expressible in schema.prisma).
CREATE UNIQUE NONCLUSTERED INDEX [MerchantApplication_phone_open_key] ON [dbo].[MerchantApplication]([phone]) WHERE [status] IN (N'DRAFT', N'IN_REVIEW', N'INFO_REQUESTED', N'APPROVAL_PENDING');

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplication_merchantId_idx] ON [dbo].[MerchantApplication]([merchantId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplicationFile_applicationId_fieldKey_idx] ON [dbo].[MerchantApplicationFile]([applicationId], [fieldKey]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantApplicationEvent_applicationId_createdAt_idx] ON [dbo].[MerchantApplicationEvent]([applicationId], [createdAt]);

-- AddForeignKey
ALTER TABLE [dbo].[MerchantApplication] ADD CONSTRAINT [MerchantApplication_merchantId_fkey] FOREIGN KEY ([merchantId]) REFERENCES [dbo].[Merchant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MerchantApplicationFile] ADD CONSTRAINT [MerchantApplicationFile_applicationId_fkey] FOREIGN KEY ([applicationId]) REFERENCES [dbo].[MerchantApplication]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[MerchantApplicationEvent] ADD CONSTRAINT [MerchantApplicationEvent_applicationId_fkey] FOREIGN KEY ([applicationId]) REFERENCES [dbo].[MerchantApplication]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

