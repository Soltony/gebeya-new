BEGIN TRY

BEGIN TRAN;

-- AlterTable: orders paid when placed ("Buy now" in the web shop). Their
-- payment no longer marks them delivered; existing orders are paid on delivery.
ALTER TABLE [dbo].[Order] ADD [prepaid] BIT NOT NULL CONSTRAINT [Order_prepaid_df] DEFAULT 0;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
