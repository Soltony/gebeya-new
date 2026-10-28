BEGIN TRY

BEGIN TRAN;

-- Customer data fetching for scoring, as on Loan's Credit_scoring branch (its migrations
-- 20260921120000_provisioned_data_max, 20260921130000_statement_parameters and
-- 20260923120000_data_fetch_settings, combined).

-- AlterTable: customer-info payloads now also hold the statement figures used by scoring,
-- which does not fit in the default NVARCHAR(1000). Widening keeps every existing value.
ALTER TABLE [dbo].[ProvisionedData] ALTER COLUMN [data] NVARCHAR(max) NOT NULL;

-- CreateTable: how customer data is fetched (single row, id = 'global')
CREATE TABLE [dbo].[DataFetchSetting] (
    [id] NVARCHAR(1000) NOT NULL CONSTRAINT [DataFetchSetting_id_df] DEFAULT 'global',
    [statementMonths] INT NOT NULL CONSTRAINT [DataFetchSetting_statementMonths_df] DEFAULT 6,
    [statementRefreshDays] INT NOT NULL CONSTRAINT [DataFetchSetting_statementRefreshDays_df] DEFAULT 7,
    [statementMaxAgeDays] INT NOT NULL CONSTRAINT [DataFetchSetting_statementMaxAgeDays_df] DEFAULT 31,
    [customerInfoRefreshDays] INT NOT NULL CONSTRAINT [DataFetchSetting_customerInfoRefreshDays_df] DEFAULT 0,
    [updatedById] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DataFetchSetting_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DataFetchSetting_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable: statement figures defined in the Scoring Engine
CREATE TABLE [dbo].[StatementParameter] (
    [id] NVARCHAR(1000) NOT NULL,
    [field] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [direction] NVARCHAR(1000) NOT NULL,
    [matchWords] NVARCHAR(1000) NOT NULL,
    [excludeWords] NVARCHAR(1000),
    [measure] NVARCHAR(1000) NOT NULL,
    [minAmount] FLOAT(53),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [StatementParameter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [StatementParameter_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [StatementParameter_field_key] UNIQUE NONCLUSTERED ([field])
);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
