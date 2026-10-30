BEGIN TRY

BEGIN TRAN;

-- YagoutPay payments are made on its own page now; earlier attempts take the same method name.
UPDATE [dbo].[DirectPendingPayment] SET [method] = 'YAGOUT_CHECKOUT' WHERE [method] = 'YAGOUT_PUSH';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
