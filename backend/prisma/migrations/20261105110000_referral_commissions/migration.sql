BEGIN TRY

BEGIN TRAN;

-- Referral commissions (modules/referrals): the points each referred order
-- earned. New table only.

-- CreateTable: one commission per order (orderId and orderReferralId are unique).
CREATE TABLE [dbo].[ReferralCommission] (
    [id] NVARCHAR(1000) NOT NULL,
    [orderId] NVARCHAR(1000) NOT NULL,
    [orderReferralId] NVARCHAR(1000) NOT NULL,
    [affiliateId] NVARCHAR(1000) NOT NULL,
    [walletCustomerId] NVARCHAR(50) NOT NULL,
    [ruleVersion] INT NOT NULL,
    [ruleSnapshot] NVARCHAR(max) NOT NULL,
    [eligibleAmount] DECIMAL(18,2) NOT NULL,
    [points] INT NOT NULL,
    [reversedPoints] INT NOT NULL CONSTRAINT [ReferralCommission_reversedPoints_df] DEFAULT 0,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [ReferralCommission_status_df] DEFAULT 'PENDING',
    [holdUntil] DATETIME2 NOT NULL,
    [availableAt] DATETIME2,
    [closedAt] DATETIME2,
    [reason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ReferralCommission_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ReferralCommission_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ReferralCommission_orderId_key] UNIQUE NONCLUSTERED ([orderId]),
    CONSTRAINT [ReferralCommission_orderReferralId_key] UNIQUE NONCLUSTERED ([orderReferralId]),
    CONSTRAINT [ReferralCommission_points_check] CHECK ([points] > 0 AND [reversedPoints] >= 0 AND [reversedPoints] <= [points]),
    CONSTRAINT [ReferralCommission_status_check] CHECK ([status] IN ('PENDING', 'AVAILABLE', 'CANCELLED', 'REVERSED'))
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReferralCommission_affiliateId_createdAt_idx] ON [dbo].[ReferralCommission]([affiliateId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReferralCommission_status_holdUntil_idx] ON [dbo].[ReferralCommission]([status], [holdUntil]);

-- AddForeignKey
ALTER TABLE [dbo].[ReferralCommission] ADD CONSTRAINT [ReferralCommission_orderReferralId_fkey] FOREIGN KEY ([orderReferralId]) REFERENCES [dbo].[OrderReferral]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ReferralCommission] ADD CONSTRAINT [ReferralCommission_affiliateId_fkey] FOREIGN KEY ([affiliateId]) REFERENCES [dbo].[ReferralAffiliate]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
