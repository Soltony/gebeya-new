BEGIN TRY

BEGIN TRAN;

-- Bank discount settlements (modules/discount-settlements): what the bank pays
-- merchants for the bank discounts on their delivered orders. New tables only:
-- nothing existing changes, so the original application is unaffected.

-- CreateTable: one payment to one merchant.
CREATE TABLE [dbo].[DiscountSettlement] (
    [id] NVARCHAR(1000) NOT NULL,
    [reference] NVARCHAR(1000) NOT NULL,
    [merchantId] NVARCHAR(1000) NOT NULL,
    [merchantName] NVARCHAR(200) NOT NULL,
    [accountNumber] NVARCHAR(100),
    [cutoffDate] NVARCHAR(10) NOT NULL,
    [firstOrderAt] DATETIME2 NOT NULL,
    [lastOrderAt] DATETIME2 NOT NULL,
    [lineCount] INT NOT NULL,
    [orderCount] INT NOT NULL,
    [amount] FLOAT(53) NOT NULL,
    [currency] NVARCHAR(1000) NOT NULL CONSTRAINT [DiscountSettlement_currency_df] DEFAULT 'ETB',
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [DiscountSettlement_status_df] DEFAULT 'PENDING_APPROVAL',
    [note] NVARCHAR(1000),
    [preparedById] NVARCHAR(1000) NOT NULL,
    [approvedById] NVARCHAR(1000),
    [approvedAt] DATETIME2,
    [paymentReference] NVARCHAR(100),
    [paidOn] NVARCHAR(10),
    [paidToAccount] NVARCHAR(100),
    [paymentNote] NVARCHAR(1000),
    [paymentRecordedById] NVARCHAR(1000),
    [paymentRecordedAt] DATETIME2,
    [voidedById] NVARCHAR(1000),
    [voidedAt] DATETIME2,
    [voidReason] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DiscountSettlement_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DiscountSettlement_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DiscountSettlement_reference_key] UNIQUE NONCLUSTERED ([reference])
);

-- CreateTable: the bank discounts a settlement pays, copied as they read.
CREATE TABLE [dbo].[DiscountSettlementLine] (
    [id] NVARCHAR(1000) NOT NULL,
    [settlementId] NVARCHAR(1000) NOT NULL,
    [orderItemDiscountId] NVARCHAR(1000) NOT NULL,
    [orderId] NVARCHAR(1000) NOT NULL,
    [orderItemId] NVARCHAR(1000) NOT NULL,
    [discountRuleId] NVARCHAR(1000) NOT NULL,
    [discountName] NVARCHAR(1000) NOT NULL,
    [itemName] NVARCHAR(1000) NOT NULL,
    [quantity] INT NOT NULL,
    [orderDate] DATETIME2 NOT NULL,
    [customer] NVARCHAR(1000) NOT NULL,
    [paymentType] NVARCHAR(1000) NOT NULL,
    [channel] NVARCHAR(1000) NOT NULL,
    [amount] FLOAT(53) NOT NULL,
    [live] BIT NOT NULL CONSTRAINT [DiscountSettlementLine_live_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DiscountSettlementLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DiscountSettlementLine_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DiscountSettlement_merchantId_status_idx] ON [dbo].[DiscountSettlement]([merchantId], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DiscountSettlement_status_createdAt_idx] ON [dbo].[DiscountSettlement]([status], [createdAt]);

-- CreateIndex: a transfer reference is recorded once (not expressible in schema.prisma).
CREATE UNIQUE NONCLUSTERED INDEX [DiscountSettlement_paymentReference_key] ON [dbo].[DiscountSettlement]([paymentReference]) WHERE [paymentReference] IS NOT NULL;

-- CreateIndex
CREATE NONCLUSTERED INDEX [DiscountSettlementLine_settlementId_idx] ON [dbo].[DiscountSettlementLine]([settlementId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DiscountSettlementLine_orderId_idx] ON [dbo].[DiscountSettlementLine]([orderId]);

-- CreateIndex: a bank discount is in one live settlement at most, so it is
-- paid once (not expressible in schema.prisma).
CREATE UNIQUE NONCLUSTERED INDEX [DiscountSettlementLine_orderItemDiscountId_live_key] ON [dbo].[DiscountSettlementLine]([orderItemDiscountId]) WHERE [live] = 1;

-- AddForeignKey
ALTER TABLE [dbo].[DiscountSettlement] ADD CONSTRAINT [DiscountSettlement_merchantId_fkey] FOREIGN KEY ([merchantId]) REFERENCES [dbo].[Merchant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DiscountSettlementLine] ADD CONSTRAINT [DiscountSettlementLine_settlementId_fkey] FOREIGN KEY ([settlementId]) REFERENCES [dbo].[DiscountSettlement]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
