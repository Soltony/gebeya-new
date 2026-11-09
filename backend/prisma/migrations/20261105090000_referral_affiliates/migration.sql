BEGIN TRY

BEGIN TRAN;

-- Affiliate Referral (modules/referrals): affiliates, the referral code used on
-- each order, and the versioned earning rules. New tables only: the original
-- application's Affiliate* tables and every existing table are unchanged.

-- CreateTable: an affiliate is a customer account (Borrower.id).
CREATE TABLE [dbo].[ReferralAffiliate] (
    [id] NVARCHAR(1000) NOT NULL,
    [customerId] NVARCHAR(50) NOT NULL,
    [code] NVARCHAR(16) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [source] NVARCHAR(10) NOT NULL,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [ReferralAffiliate_status_df] DEFAULT 'ACTIVE',
    [statusReason] NVARCHAR(500),
    [createdById] NVARCHAR(1000),
    [statusChangedById] NVARCHAR(1000),
    [statusChangedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ReferralAffiliate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ReferralAffiliate_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ReferralAffiliate_customerId_key] UNIQUE NONCLUSTERED ([customerId]),
    CONSTRAINT [ReferralAffiliate_code_key] UNIQUE NONCLUSTERED ([code]),
    CONSTRAINT [ReferralAffiliate_source_check] CHECK ([source] IN ('SELF', 'ADMIN')),
    CONSTRAINT [ReferralAffiliate_status_check] CHECK ([status] IN ('ACTIVE', 'INACTIVE'))
);

-- CreateTable: one referral code per order (orderId is unique).
CREATE TABLE [dbo].[OrderReferral] (
    [id] NVARCHAR(1000) NOT NULL,
    [orderId] NVARCHAR(1000) NOT NULL,
    [affiliateId] NVARCHAR(1000) NOT NULL,
    [customerId] NVARCHAR(50) NOT NULL,
    [codeUsed] NVARCHAR(16) NOT NULL,
    [ruleVersion] INT NOT NULL,
    [paymentType] NVARCHAR(10) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [OrderReferral_status_df] DEFAULT 'ATTRIBUTED',
    [statusReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OrderReferral_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OrderReferral_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [OrderReferral_orderId_key] UNIQUE NONCLUSTERED ([orderId]),
    CONSTRAINT [OrderReferral_status_check] CHECK ([status] IN ('ATTRIBUTED', 'EARNED', 'NOT_ELIGIBLE', 'CANCELLED'))
);

-- CreateTable: earning rules, one row per approved change.
CREATE TABLE [dbo].[ReferralRuleSetVersion] (
    [id] NVARCHAR(1000) NOT NULL,
    [version] INT NOT NULL,
    [config] NVARCHAR(max) NOT NULL,
    [createdById] NVARCHAR(1000) NOT NULL,
    [approvedById] NVARCHAR(1000) NOT NULL,
    [changeRequestId] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ReferralRuleSetVersion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ReferralRuleSetVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ReferralRuleSetVersion_version_key] UNIQUE NONCLUSTERED ([version])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReferralAffiliate_status_idx] ON [dbo].[ReferralAffiliate]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderReferral_affiliateId_createdAt_idx] ON [dbo].[OrderReferral]([affiliateId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderReferral_customerId_idx] ON [dbo].[OrderReferral]([customerId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderReferral_status_idx] ON [dbo].[OrderReferral]([status]);

-- AddForeignKey
ALTER TABLE [dbo].[OrderReferral] ADD CONSTRAINT [OrderReferral_orderId_fkey] FOREIGN KEY ([orderId]) REFERENCES [dbo].[Order]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OrderReferral] ADD CONSTRAINT [OrderReferral_affiliateId_fkey] FOREIGN KEY ([affiliateId]) REFERENCES [dbo].[ReferralAffiliate]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
