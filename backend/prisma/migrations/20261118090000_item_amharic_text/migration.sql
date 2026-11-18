BEGIN TRY

BEGIN TRAN;

-- AlterTable: an item's Amharic name and description, entered by the merchant
-- next to the English ones and shown to shoppers using Amharic. NVARCHAR so
-- Ethiopic text is stored as typed.
ALTER TABLE [dbo].[Item] ADD [nameAm] NVARCHAR(1000),
[descriptionAm] NVARCHAR(max);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
