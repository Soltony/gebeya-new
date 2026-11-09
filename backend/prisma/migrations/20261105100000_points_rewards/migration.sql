BEGIN TRY

BEGIN TRAN;

-- Points & Rewards (modules/points): one wallet per customer, an insert-only
-- ledger, redemptions at checkout and the global exchange rate. New tables
-- only: every existing table is unchanged.

-- CreateTable: one wallet per customer (Borrower.id).
CREATE TABLE [dbo].[PointsWallet] (
    [id] NVARCHAR(1000) NOT NULL,
    [customerId] NVARCHAR(50) NOT NULL,
    [pendingPoints] INT NOT NULL CONSTRAINT [PointsWallet_pendingPoints_df] DEFAULT 0,
    [availablePoints] INT NOT NULL CONSTRAINT [PointsWallet_availablePoints_df] DEFAULT 0,
    [reservedPoints] INT NOT NULL CONSTRAINT [PointsWallet_reservedPoints_df] DEFAULT 0,
    [totalEarned] INT NOT NULL CONSTRAINT [PointsWallet_totalEarned_df] DEFAULT 0,
    [totalRedeemed] INT NOT NULL CONSTRAINT [PointsWallet_totalRedeemed_df] DEFAULT 0,
    [totalReversed] INT NOT NULL CONSTRAINT [PointsWallet_totalReversed_df] DEFAULT 0,
    [totalAdjusted] INT NOT NULL CONSTRAINT [PointsWallet_totalAdjusted_df] DEFAULT 0,
    [version] INT NOT NULL CONSTRAINT [PointsWallet_version_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PointsWallet_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PointsWallet_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PointsWallet_customerId_key] UNIQUE NONCLUSTERED ([customerId]),
    -- Pending and reserved points can never go below zero (not expressible in schema.prisma).
    CONSTRAINT [PointsWallet_pendingPoints_check] CHECK ([pendingPoints] >= 0),
    CONSTRAINT [PointsWallet_reservedPoints_check] CHECK ([reservedPoints] >= 0)
);

-- CreateTable: the ledger (insert-only).
CREATE TABLE [dbo].[PointsTransaction] (
    [id] NVARCHAR(1000) NOT NULL,
    [reference] NVARCHAR(30) NOT NULL,
    [idempotencyKey] NVARCHAR(200) NOT NULL,
    [walletId] NVARCHAR(1000) NOT NULL,
    [type] NVARCHAR(20) NOT NULL,
    [points] INT NOT NULL,
    [pendingDelta] INT NOT NULL CONSTRAINT [PointsTransaction_pendingDelta_df] DEFAULT 0,
    [availableDelta] INT NOT NULL CONSTRAINT [PointsTransaction_availableDelta_df] DEFAULT 0,
    [reservedDelta] INT NOT NULL CONSTRAINT [PointsTransaction_reservedDelta_df] DEFAULT 0,
    [pendingAfter] INT NOT NULL,
    [availableAfter] INT NOT NULL,
    [reservedAfter] INT NOT NULL,
    [sourceType] NVARCHAR(30) NOT NULL,
    [sourceId] NVARCHAR(200) NOT NULL,
    [ratePoints] INT,
    [rateBirrCents] INT,
    [birrAmount] DECIMAL(18,2),
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [PointsTransaction_status_df] DEFAULT 'POSTED',
    [note] NVARCHAR(500),
    [createdById] NVARCHAR(1000),
    [approvedById] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PointsTransaction_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PointsTransaction_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PointsTransaction_reference_key] UNIQUE NONCLUSTERED ([reference]),
    CONSTRAINT [PointsTransaction_idempotencyKey_key] UNIQUE NONCLUSTERED ([idempotencyKey]),
    CONSTRAINT [PointsTransaction_type_check] CHECK ([type] IN ('EARN_PENDING', 'EARN_RELEASE', 'EARN_CANCEL', 'REVERSAL', 'RESERVE', 'RESERVE_RELEASE', 'REDEEM', 'REDEEM_REFUND', 'ADJUST'))
);

-- CreateTable: points used as a discount on one order.
CREATE TABLE [dbo].[PointsRedemption] (
    [id] NVARCHAR(1000) NOT NULL,
    [orderId] NVARCHAR(1000) NOT NULL,
    [walletId] NVARCHAR(1000) NOT NULL,
    [customerId] NVARCHAR(50) NOT NULL,
    [requestId] NVARCHAR(100) NOT NULL,
    [points] INT NOT NULL,
    [discountAmount] DECIMAL(18,2) NOT NULL,
    [ratePoints] INT NOT NULL,
    [rateBirrCents] INT NOT NULL,
    [configVersion] INT NOT NULL,
    [paymentType] NVARCHAR(10) NOT NULL,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [PointsRedemption_status_df] DEFAULT 'RESERVED',
    [refundedPoints] INT NOT NULL CONSTRAINT [PointsRedemption_refundedPoints_df] DEFAULT 0,
    [closedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PointsRedemption_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PointsRedemption_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PointsRedemption_orderId_key] UNIQUE NONCLUSTERED ([orderId]),
    CONSTRAINT [PointsRedemption_requestId_key] UNIQUE NONCLUSTERED ([requestId]),
    CONSTRAINT [PointsRedemption_points_check] CHECK ([points] > 0 AND [refundedPoints] >= 0 AND [refundedPoints] <= [points]),
    CONSTRAINT [PointsRedemption_status_check] CHECK ([status] IN ('RESERVED', 'REDEEMED', 'RELEASED', 'REFUNDED'))
);

-- CreateTable: the global exchange rate and redemption policy, one row per approved change.
CREATE TABLE [dbo].[PointsConfigurationVersion] (
    [id] NVARCHAR(1000) NOT NULL,
    [version] INT NOT NULL,
    [ratePoints] INT NOT NULL,
    [rateBirrCents] INT NOT NULL,
    [redemptionEnabled] BIT NOT NULL,
    [minRedemptionPoints] INT NOT NULL,
    [maxRedemptionPercent] DECIMAL(5,2) NOT NULL,
    [createdById] NVARCHAR(1000) NOT NULL,
    [approvedById] NVARCHAR(1000) NOT NULL,
    [changeRequestId] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PointsConfigurationVersion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PointsConfigurationVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PointsConfigurationVersion_version_key] UNIQUE NONCLUSTERED ([version]),
    CONSTRAINT [PointsConfigurationVersion_rate_check] CHECK ([ratePoints] > 0 AND [rateBirrCents] > 0),
    CONSTRAINT [PointsConfigurationVersion_percent_check] CHECK ([maxRedemptionPercent] > 0 AND [maxRedemptionPercent] <= 100)
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PointsTransaction_walletId_createdAt_idx] ON [dbo].[PointsTransaction]([walletId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PointsTransaction_sourceType_sourceId_idx] ON [dbo].[PointsTransaction]([sourceType], [sourceId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PointsTransaction_type_createdAt_idx] ON [dbo].[PointsTransaction]([type], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PointsRedemption_status_idx] ON [dbo].[PointsRedemption]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PointsRedemption_customerId_idx] ON [dbo].[PointsRedemption]([customerId]);

-- AddForeignKey
ALTER TABLE [dbo].[PointsTransaction] ADD CONSTRAINT [PointsTransaction_walletId_fkey] FOREIGN KEY ([walletId]) REFERENCES [dbo].[PointsWallet]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PointsRedemption] ADD CONSTRAINT [PointsRedemption_walletId_fkey] FOREIGN KEY ([walletId]) REFERENCES [dbo].[PointsWallet]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
