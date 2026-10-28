BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[DataProvisioningUpload] ADD [purpose] NVARCHAR(1000) NOT NULL CONSTRAINT [DataProvisioningUpload_purpose_df] DEFAULT 'DATA';

-- AlterTable
ALTER TABLE [dbo].[ScoringConfigurationHistory] ADD [approvedById] NVARCHAR(1000),
[submittedById] NVARCHAR(1000);

-- CreateTable
CREATE TABLE [dbo].[CreditScoreDecision] (
    [id] NVARCHAR(1000) NOT NULL,
    [borrowerId] NVARCHAR(1000) NOT NULL,
    [providerId] NVARCHAR(1000) NOT NULL,
    [productId] NVARCHAR(1000) NOT NULL,
    [scoringConfigId] NVARCHAR(1000),
    [score] INT NOT NULL,
    [maxScore] INT NOT NULL,
    [breakdown] NVARCHAR(max) NOT NULL,
    [tierFromScore] INT,
    [tierToScore] INT,
    [tierLoanAmount] FLOAT(53),
    [maxLoanAmount] FLOAT(53) NOT NULL,
    [requestedAmount] FLOAT(53),
    [isEligible] BIT NOT NULL,
    [reason] NVARCHAR(1000) NOT NULL,
    [loanId] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CreditScoreDecision_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CreditScoreDecision_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CreditScoreDecision_borrowerId_createdAt_idx] ON [dbo].[CreditScoreDecision]([borrowerId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CreditScoreDecision_productId_createdAt_idx] ON [dbo].[CreditScoreDecision]([productId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CreditScoreDecision_loanId_idx] ON [dbo].[CreditScoreDecision]([loanId]);

-- Eligibility allow-lists are product access lists, not scoring data. Mark the
-- lists products use now and, where JSON functions exist (compatibility level
-- 130+), the uploads created by approved EligibilityList changes.
-- (EXEC: the column was added in this batch, so the statements are compiled late.)
EXEC(N'UPDATE u SET [purpose] = N''ELIGIBILITY''
FROM [dbo].[DataProvisioningUpload] u
WHERE EXISTS (SELECT 1 FROM [dbo].[LoanProduct] p WHERE p.[eligibilityUploadId] = u.[id])');

IF (SELECT [compatibility_level] FROM sys.databases WHERE [name] = DB_NAME()) >= 130
EXEC(N'UPDATE u SET [purpose] = N''ELIGIBILITY''
FROM [dbo].[DataProvisioningUpload] u
WHERE u.[purpose] = N''DATA'' AND EXISTS (
  SELECT 1 FROM [dbo].[PendingChange] c
  WHERE c.[entityType] = N''EligibilityList''
    AND c.[status] = N''APPROVED''
    AND c.[createdById] = u.[uploadedBy]
    AND ISJSON(c.[payload]) = 1
    AND JSON_VALUE(c.[payload], N''$.created.configId'') = u.[configId]
    AND JSON_VALUE(c.[payload], N''$.created.fileName'') = u.[fileName])');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
