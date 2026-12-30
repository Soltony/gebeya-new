BEGIN TRY

BEGIN TRAN;

-- AlterTable: YagoutPay's page for a payment made through its checkout API, where
-- the customer is sent to pay. Empty on every payment from before that API, which
-- YagoutPay cannot be asked about: those are still settled by hand.
ALTER TABLE [dbo].[DirectPendingPayment] ADD [checkoutUrl] NVARCHAR(1000);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
