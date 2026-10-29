BEGIN TRY

BEGIN TRAN;

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_productId_disbursedDate_idx] ON [dbo].[Loan]([productId], [disbursedDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_disbursedDate_idx] ON [dbo].[Loan]([disbursedDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_borrowerId_idx] ON [dbo].[Loan]([borrowerId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_repaymentStatus_dueDate_idx] ON [dbo].[Loan]([repaymentStatus], [dueDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Payment_loanId_idx] ON [dbo].[Payment]([loanId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Payment_date_idx] ON [dbo].[Payment]([date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JournalEntry_loanId_idx] ON [dbo].[JournalEntry]([loanId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JournalEntry_providerId_date_idx] ON [dbo].[JournalEntry]([providerId], [date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JournalEntry_date_idx] ON [dbo].[JournalEntry]([date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LedgerEntry_journalEntryId_idx] ON [dbo].[LedgerEntry]([journalEntryId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LedgerEntry_ledgerAccountId_idx] ON [dbo].[LedgerEntry]([ledgerAccountId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PendingPayment_loanId_status_idx] ON [dbo].[PendingPayment]([loanId], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PaymentTransaction_txnRef_idx] ON [dbo].[PaymentTransaction]([txnRef]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
