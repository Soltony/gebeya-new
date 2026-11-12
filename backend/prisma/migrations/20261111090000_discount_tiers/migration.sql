BEGIN TRY

BEGIN TRAN;

-- AlterTable: tiered discounts. A rule with tiers keeps JSON
-- { basis: QUANTITY | AMOUNT, tiers: [{ from, to, value }] }; existing rows
-- stay null and keep their single value.
ALTER TABLE [dbo].[DiscountRule] ADD [tiers] NVARCHAR(max);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
