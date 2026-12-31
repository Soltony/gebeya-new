BEGIN TRY

BEGIN TRAN;

-- Merchant payouts (modules/merchant-payouts): what NIB pays merchants for the
-- orders customers paid on YagoutPay, whose money lands in NIB's own YagoutPay
-- wallet. Two new tables, and one new column on DirectPendingPayment.

-- AlterTable: whether a YagoutPay payment was made on its sandbox, where no money
-- moves. Null when nobody recorded it: such a payment counts as a test, and is
-- never paid to a merchant.
ALTER TABLE [dbo].[DirectPendingPayment] ADD [sandbox] BIT;

-- The address of YagoutPay's page tells it for the payments made so far. Payments
-- from before its checkout API have no address, and stay null.
-- (EXEC: the column was added in this batch, so the statement is compiled late.)
EXEC(N'UPDATE [dbo].[DirectPendingPayment]
SET [sandbox] = CASE WHEN [checkoutUrl] LIKE N''%/sandbox/%'' THEN 1 ELSE 0 END
WHERE [method] = N''YAGOUT_CHECKOUT'' AND [checkoutUrl] IS NOT NULL');

-- CreateTable: one payment to one merchant.
CREATE TABLE [dbo].[MerchantPayout] (
    [id] NVARCHAR(1000) NOT NULL,
    [reference] NVARCHAR(1000) NOT NULL,
    [merchantId] NVARCHAR(1000) NOT NULL,
    [merchantName] NVARCHAR(200) NOT NULL,
    [accountNumber] NVARCHAR(100),
    [cutoffDate] NVARCHAR(10) NOT NULL,
    [firstPaidAt] DATETIME2 NOT NULL,
    [lastPaidAt] DATETIME2 NOT NULL,
    [paymentCount] INT NOT NULL,
    [amount] FLOAT(53) NOT NULL,
    [currency] NVARCHAR(1000) NOT NULL CONSTRAINT [MerchantPayout_currency_df] DEFAULT 'ETB',
    [sandbox] BIT NOT NULL,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [MerchantPayout_status_df] DEFAULT 'PENDING_APPROVAL',
    [note] NVARCHAR(1000),
    [preparedById] NVARCHAR(1000) NOT NULL,
    [approvedById] NVARCHAR(1000),
    [approvedAt] DATETIME2,
    [transferReference] NVARCHAR(100),
    [paidOn] NVARCHAR(10),
    [paidToAccount] NVARCHAR(100),
    [transferNote] NVARCHAR(1000),
    [transferRecordedById] NVARCHAR(1000),
    [transferRecordedAt] DATETIME2,
    [voidedById] NVARCHAR(1000),
    [voidedAt] DATETIME2,
    [voidReason] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MerchantPayout_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [MerchantPayout_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [MerchantPayout_reference_key] UNIQUE NONCLUSTERED ([reference])
);

-- CreateTable: the YagoutPay payments a payout covers, copied as they read.
CREATE TABLE [dbo].[MerchantPayoutLine] (
    [id] NVARCHAR(1000) NOT NULL,
    [payoutId] NVARCHAR(1000) NOT NULL,
    [paymentId] NVARCHAR(1000) NOT NULL,
    [orderId] NVARCHAR(1000) NOT NULL,
    [transactionRef] NVARCHAR(1000) NOT NULL,
    [yagoutReference] NVARCHAR(1000),
    [walletType] NVARCHAR(50),
    [paidAt] DATETIME2 NOT NULL,
    [customer] NVARCHAR(1000) NOT NULL,
    [channel] NVARCHAR(1000) NOT NULL,
    [amount] FLOAT(53) NOT NULL,
    [live] BIT NOT NULL CONSTRAINT [MerchantPayoutLine_live_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MerchantPayoutLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [MerchantPayoutLine_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantPayout_merchantId_status_idx] ON [dbo].[MerchantPayout]([merchantId], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantPayout_status_createdAt_idx] ON [dbo].[MerchantPayout]([status], [createdAt]);

-- CreateIndex: a transfer reference is recorded once, test payouts apart (not
-- expressible in schema.prisma).
CREATE UNIQUE NONCLUSTERED INDEX [MerchantPayout_transferReference_key] ON [dbo].[MerchantPayout]([transferReference], [sandbox]) WHERE [transferReference] IS NOT NULL;

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantPayoutLine_payoutId_idx] ON [dbo].[MerchantPayoutLine]([payoutId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MerchantPayoutLine_orderId_idx] ON [dbo].[MerchantPayoutLine]([orderId]);

-- CreateIndex: a payment is in one live payout at most, so it is paid over once
-- (not expressible in schema.prisma).
CREATE UNIQUE NONCLUSTERED INDEX [MerchantPayoutLine_paymentId_live_key] ON [dbo].[MerchantPayoutLine]([paymentId]) WHERE [live] = 1;

-- AddForeignKey
ALTER TABLE [dbo].[MerchantPayout] ADD CONSTRAINT [MerchantPayout_merchantId_fkey] FOREIGN KEY ([merchantId]) REFERENCES [dbo].[Merchant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MerchantPayoutLine] ADD CONSTRAINT [MerchantPayoutLine_payoutId_fkey] FOREIGN KEY ([payoutId]) REFERENCES [dbo].[MerchantPayout]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MerchantPayoutLine] ADD CONSTRAINT [MerchantPayoutLine_paymentId_fkey] FOREIGN KEY ([paymentId]) REFERENCES [dbo].[DirectPendingPayment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
