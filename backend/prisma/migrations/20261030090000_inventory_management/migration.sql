BEGIN TRY

BEGIN TRAN;

-- Stock recorded per item and location (InventoryLevel, dropped below) moves
-- into CombinationInventoryLevel under the empty combination key. This runs
-- before the column rename: the batch is compiled up front, so it has to name
-- the column as it is when the batch starts.
INSERT INTO [dbo].[CombinationInventoryLevel]
    ([id], [itemId], [locationId], [combinationKey], [optionValueIds], [quantityAvailable], [reservedQuantity], [createdAt], [updatedAt])
SELECT CONCAT(N'inv', [il].[id]), [il].[itemId], [il].[stockLocationId], N'', N'[]', [il].[quantity], 0, CURRENT_TIMESTAMP, [il].[updatedAt]
FROM [dbo].[InventoryLevel] [il]
WHERE [il].[quantity] > 0
  AND NOT EXISTS (
    SELECT 1 FROM [dbo].[CombinationInventoryLevel] [c]
    WHERE [c].[itemId] = [il].[itemId]
      AND [c].[locationId] = [il].[stockLocationId]
      AND [c].[combinationKey] = N''
  );

-- DropForeignKey
ALTER TABLE [dbo].[InventoryLevel] DROP CONSTRAINT [InventoryLevel_itemId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[InventoryLevel] DROP CONSTRAINT [InventoryLevel_stockLocationId_fkey];

-- DropTable
DROP TABLE [dbo].[InventoryLevel];

-- AlterTable: Item.stockQuantity was never read or written.
ALTER TABLE [dbo].[Item] DROP CONSTRAINT [Item_stockQuantity_df];
ALTER TABLE [dbo].[Item] DROP COLUMN [stockQuantity];
ALTER TABLE [dbo].[Item] ADD [lowStockThreshold] INT,
[trackInventory] BIT NOT NULL CONSTRAINT [Item_trackInventory_df] DEFAULT 0;

-- AlterTable
ALTER TABLE [dbo].[OrderItem] ADD [stockTracked] BIT NOT NULL CONSTRAINT [OrderItem_stockTracked_df] DEFAULT 0;

-- AlterTable: quantityAvailable held the count on hand; renamed, keeping the data.
EXEC sp_rename N'dbo.CombinationInventoryLevel.quantityAvailable', N'quantityOnHand', N'COLUMN';
EXEC sp_rename N'dbo.CombinationInventoryLevel_quantityAvailable_df', N'CombinationInventoryLevel_quantityOnHand_df', N'OBJECT';
ALTER TABLE [dbo].[CombinationInventoryLevel] DROP COLUMN [lowStockThreshold];

-- CreateTable
CREATE TABLE [dbo].[OrderItemStockAllocation] (
    [id] NVARCHAR(1000) NOT NULL,
    [orderItemId] NVARCHAR(1000) NOT NULL,
    [stockLevelId] NVARCHAR(1000) NOT NULL,
    [locationId] NVARCHAR(1000) NOT NULL,
    [locationName] NVARCHAR(1000) NOT NULL,
    [combinationLabel] NVARCHAR(500) NOT NULL,
    [quantity] INT NOT NULL,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [OrderItemStockAllocation_status_df] DEFAULT 'RESERVED',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OrderItemStockAllocation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OrderItemStockAllocation_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[StockMovement] (
    [id] NVARCHAR(1000) NOT NULL,
    [itemId] NVARCHAR(1000) NOT NULL,
    [locationId] NVARCHAR(1000) NOT NULL,
    [locationName] NVARCHAR(1000) NOT NULL,
    [combinationKey] NVARCHAR(1000) NOT NULL,
    [combinationLabel] NVARCHAR(500) NOT NULL,
    [type] NVARCHAR(1000) NOT NULL,
    [onHandChange] INT NOT NULL CONSTRAINT [StockMovement_onHandChange_df] DEFAULT 0,
    [reservedChange] INT NOT NULL CONSTRAINT [StockMovement_reservedChange_df] DEFAULT 0,
    [onHandAfter] INT NOT NULL,
    [reservedAfter] INT NOT NULL,
    [reason] NVARCHAR(500),
    [orderId] NVARCHAR(1000),
    [actorId] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [StockMovement_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [StockMovement_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderItemStockAllocation_orderItemId_idx] ON [dbo].[OrderItemStockAllocation]([orderItemId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrderItemStockAllocation_stockLevelId_status_idx] ON [dbo].[OrderItemStockAllocation]([stockLevelId], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [StockMovement_itemId_createdAt_idx] ON [dbo].[StockMovement]([itemId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [StockMovement_locationId_createdAt_idx] ON [dbo].[StockMovement]([locationId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [StockMovement_orderId_idx] ON [dbo].[StockMovement]([orderId]);

-- AddForeignKey
ALTER TABLE [dbo].[OrderItemStockAllocation] ADD CONSTRAINT [OrderItemStockAllocation_orderItemId_fkey] FOREIGN KEY ([orderItemId]) REFERENCES [dbo].[OrderItem]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[StockMovement] ADD CONSTRAINT [StockMovement_itemId_fkey] FOREIGN KEY ([itemId]) REFERENCES [dbo].[Item]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
