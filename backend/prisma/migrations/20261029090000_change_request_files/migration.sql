BEGIN TRY

BEGIN TRAN;

-- CreateTable: files sent with change requests (data provisioning uploads, eligibility lists),
-- kept out of PendingChange.payload, which refers to them by created.fileId.
CREATE TABLE [dbo].[ChangeRequestFile] (
    [id] NVARCHAR(1000) NOT NULL,
    [fileName] NVARCHAR(260) NOT NULL,
    [size] INT NOT NULL,
    [content] VARBINARY(max) NOT NULL,
    [createdById] NVARCHAR(1000) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChangeRequestFile_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChangeRequestFile_pkey] PRIMARY KEY CLUSTERED ([id])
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
