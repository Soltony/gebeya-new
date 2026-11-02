BEGIN TRY

BEGIN TRAN;

-- AlterTable: bank and merchant discounts with several targets, a minimum
-- amount, a cap and the stacking choice. Existing rows keep their meaning:
-- a null merchantId is a bank rule, itemId / categoryId stay its target.
ALTER TABLE [dbo].[DiscountRule] ADD [categoryIds] NVARCHAR(max),
[itemIds] NVARCHAR(max),
[maxDiscountAmount] FLOAT(53),
[merchantIds] NVARCHAR(max),
[minAmount] FLOAT(53),
[stackable] BIT NOT NULL CONSTRAINT [DiscountRule_stackable_df] DEFAULT 1;

-- CreateTable
CREATE TABLE [dbo].[OrderItemDiscount] (
    [id] NVARCHAR(1000) NOT NULL,
    [orderItemId] NVARCHAR(1000) NOT NULL,
    [discountRuleId] NVARCHAR(1000) NOT NULL,
    [scope] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [type] NVARCHAR(1000) NOT NULL,
    [value] FLOAT(53) NOT NULL,
    [amount] FLOAT(53) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OrderItemDiscount_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [OrderItemDiscount_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderItemDiscount_orderItemId_idx] ON [dbo].[OrderItemDiscount]([orderItemId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderItemDiscount_discountRuleId_idx] ON [dbo].[OrderItemDiscount]([discountRuleId]);

-- AddForeignKey
ALTER TABLE [dbo].[OrderItemDiscount] ADD CONSTRAINT [OrderItemDiscount_orderItemId_fkey] FOREIGN KEY ([orderItemId]) REFERENCES [dbo].[OrderItem]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
