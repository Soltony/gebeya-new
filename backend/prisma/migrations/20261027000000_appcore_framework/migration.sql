-- ─────────────────────────────────────────────────────────────────────────────
-- AppCore framework on the Gebeya database (additive only).
--
--   • AppCore identity columns on [User] and [Role] (nullable or defaulted, so the
--     original Gebeya application keeps working on the same tables)
--   • framework tables: audit trail (hash chain), approvals, notifications,
--     reference data, settings, password history, retention runs
--   • tamper resistance for audit_logs (sequence, append-only trigger, TRUNCATE guard)
--
-- No existing column, index or constraint is changed or dropped.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[User] ADD [createdBy] NVARCHAR(64),
[deletedAt] DATETIME2,
[deletedBy] NVARCHAR(64),
[externalProvider] NVARCHAR(64),
[externalSubject] NVARCHAR(255),
[failedLoginAttempts] INT NOT NULL CONSTRAINT [User_failedLoginAttempts_df] DEFAULT 0,
[lastLoginAt] DATETIME2,
[lockedUntil] DATETIME2,
[mfaEnabled] BIT NOT NULL CONSTRAINT [User_mfaEnabled_df] DEFAULT 0,
[mfaMethod] NVARCHAR(16),
[mfaSecret] NVARCHAR(512),
[passwordChangedAt] DATETIME2,
[updatedBy] NVARCHAR(64),
[version] INT NOT NULL CONSTRAINT [User_version_df] DEFAULT 1;

-- AlterTable
ALTER TABLE [dbo].[Role] ADD [code] NVARCHAR(64),
[createdAt] DATETIME2 NOT NULL CONSTRAINT [Role_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
[createdBy] NVARCHAR(64),
[deletedAt] DATETIME2,
[deletedBy] NVARCHAR(64),
[description] NVARCHAR(500),
[isSystem] BIT NOT NULL CONSTRAINT [Role_isSystem_df] DEFAULT 0,
[updatedAt] DATETIME2 NOT NULL CONSTRAINT [Role_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
[updatedBy] NVARCHAR(64),
[version] INT NOT NULL CONSTRAINT [Role_version_df] DEFAULT 1;

-- CreateTable
CREATE TABLE [dbo].[password_history] (
    [id] NVARCHAR(36) NOT NULL,
    [userId] NVARCHAR(1000) NOT NULL,
    [passwordHash] NVARCHAR(255) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [password_history_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [password_history_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateSequence: chain positions are drawn before a row is hashed
CREATE SEQUENCE [dbo].[audit_logs_seq] AS BIGINT START WITH 1 INCREMENT BY 1 NO CACHE;

-- CreateTable
CREATE TABLE [dbo].[audit_logs] (
    [id] NVARCHAR(36) NOT NULL,
    [seq] BIGINT NOT NULL CONSTRAINT [audit_logs_seq_df] DEFAULT NEXT VALUE FOR [dbo].[audit_logs_seq],
    [prev_hash] CHAR(64),
    [hash] CHAR(64),
    [occurred_at] DATETIME2 NOT NULL CONSTRAINT [audit_logs_occurred_at_df] DEFAULT CURRENT_TIMESTAMP,
    [actor_id] NVARCHAR(64),
    [actor_username] NVARCHAR(64),
    [action] NVARCHAR(96) NOT NULL,
    [category] NVARCHAR(32) NOT NULL,
    [resource_type] NVARCHAR(64),
    [resource_id] NVARCHAR(128),
    [outcome] NVARCHAR(16) NOT NULL,
    [error_code] NVARCHAR(64),
    [ip_address] NVARCHAR(64),
    [user_agent] NVARCHAR(512),
    [correlation_id] NVARCHAR(64),
    [metadata] NVARCHAR(max),
    CONSTRAINT [audit_logs_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [audit_logs_seq_key] UNIQUE NONCLUSTERED ([seq])
);

-- CreateTable
CREATE TABLE [dbo].[audit_logs_truncate_guard] (
    [id] INT NOT NULL,
    [audit_log_id] NVARCHAR(36) NOT NULL,
    CONSTRAINT [audit_logs_truncate_guard_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[audit_checkpoints] (
    [id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [audit_checkpoints_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [kind] NVARCHAR(16) NOT NULL,
    [seq] BIGINT NOT NULL,
    [hash] CHAR(64) NOT NULL,
    [from_seq] BIGINT,
    [record_count] INT NOT NULL,
    [archive_ref] NVARCHAR(512),
    [created_by] NVARCHAR(64),
    CONSTRAINT [audit_checkpoints_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[retention_runs] (
    [id] NVARCHAR(36) NOT NULL,
    [started_at] DATETIME2 NOT NULL CONSTRAINT [retention_runs_started_at_df] DEFAULT CURRENT_TIMESTAMP,
    [finished_at] DATETIME2,
    [trigger] NVARCHAR(16) NOT NULL,
    [dry_run] BIT NOT NULL,
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [retention_runs_status_df] DEFAULT 'RUNNING',
    [triggered_by] NVARCHAR(64),
    [results] NVARCHAR(max),
    [error] NVARCHAR(1000),
    CONSTRAINT [retention_runs_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[approval_requests] (
    [id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [approval_requests_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [version] INT NOT NULL CONSTRAINT [approval_requests_version_df] DEFAULT 1,
    [action] NVARCHAR(96) NOT NULL,
    [resource_type] NVARCHAR(64) NOT NULL,
    [resource_id] NVARCHAR(128),
    [summary] NVARCHAR(300) NOT NULL,
    [payload] NVARCHAR(max) NOT NULL,
    [before] NVARCHAR(max),
    [after] NVARCHAR(max),
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [approval_requests_status_df] DEFAULT 'PENDING',
    [maker_id] NVARCHAR(64) NOT NULL,
    [maker_name] NVARCHAR(160) NOT NULL,
    [maker_comment] NVARCHAR(1000),
    [checker_id] NVARCHAR(64),
    [checker_name] NVARCHAR(160),
    [checker_comment] NVARCHAR(1000),
    [checker_permissions] NVARCHAR(max) NOT NULL CONSTRAINT [approval_requests_checker_permissions_df] DEFAULT '[]',
    [decided_at] DATETIME2,
    [expires_at] DATETIME2 NOT NULL,
    [result] NVARCHAR(max),
    [error_code] NVARCHAR(64),
    [correlation_id] NVARCHAR(64),
    CONSTRAINT [approval_requests_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[notifications] (
    [id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [notifications_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [recipient_id] NVARCHAR(1000) NOT NULL,
    [category] NVARCHAR(32) NOT NULL,
    [severity] NVARCHAR(16) NOT NULL CONSTRAINT [notifications_severity_df] DEFAULT 'INFO',
    [template] NVARCHAR(96) NOT NULL,
    [params] NVARCHAR(max),
    [title] NVARCHAR(200) NOT NULL,
    [body] NVARCHAR(2000) NOT NULL,
    [link] NVARCHAR(512),
    [sender_name] NVARCHAR(160),
    [thread_key] NVARCHAR(128),
    [read_at] DATETIME2,
    [starred_at] DATETIME2,
    [archived_at] DATETIME2,
    [deleted_at] DATETIME2,
    CONSTRAINT [notifications_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[notification_preferences] (
    [user_id] NVARCHAR(1000) NOT NULL,
    [category] NVARCHAR(32) NOT NULL,
    [in_app] BIT NOT NULL CONSTRAINT [notification_preferences_in_app_df] DEFAULT 1,
    [email] BIT NOT NULL CONSTRAINT [notification_preferences_email_df] DEFAULT 0,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [notification_preferences_pkey] PRIMARY KEY CLUSTERED ([user_id],[category])
);

-- CreateTable
CREATE TABLE [dbo].[reference_data_types] (
    [id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [reference_data_types_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [created_by] NVARCHAR(64),
    [updated_by] NVARCHAR(64),
    [version] INT NOT NULL CONSTRAINT [reference_data_types_version_df] DEFAULT 1,
    [deleted_at] DATETIME2,
    [deleted_by] NVARCHAR(64),
    [code] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(500),
    [is_system] BIT NOT NULL CONSTRAINT [reference_data_types_is_system_df] DEFAULT 0,
    [attributes] NVARCHAR(max) NOT NULL CONSTRAINT [reference_data_types_attributes_df] DEFAULT '[]',
    [parent_type_code] NVARCHAR(64),
    CONSTRAINT [reference_data_types_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [reference_data_types_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[reference_data_items] (
    [id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [reference_data_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [created_by] NVARCHAR(64),
    [updated_by] NVARCHAR(64),
    [version] INT NOT NULL CONSTRAINT [reference_data_items_version_df] DEFAULT 1,
    [deleted_at] DATETIME2,
    [deleted_by] NVARCHAR(64),
    [type_id] NVARCHAR(36) NOT NULL,
    [code] NVARCHAR(64) NOT NULL,
    [label] NVARCHAR(160) NOT NULL,
    [labels] NVARCHAR(max) NOT NULL CONSTRAINT [reference_data_items_labels_df] DEFAULT '{}',
    [description] NVARCHAR(500),
    [sort_order] INT NOT NULL CONSTRAINT [reference_data_items_sort_order_df] DEFAULT 0,
    [active] BIT NOT NULL CONSTRAINT [reference_data_items_active_df] DEFAULT 1,
    [valid_from] DATETIME2,
    [valid_to] DATETIME2,
    [parent_code] NVARCHAR(64),
    [attributes] NVARCHAR(max) NOT NULL CONSTRAINT [reference_data_items_attributes_df] DEFAULT '{}',
    CONSTRAINT [reference_data_items_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [reference_data_items_type_id_code_key] UNIQUE NONCLUSTERED ([type_id],[code])
);

-- CreateTable
CREATE TABLE [dbo].[settings] (
    [key] NVARCHAR(100) NOT NULL,
    [value] NVARCHAR(max) NOT NULL,
    [updated_at] DATETIME2 NOT NULL,
    [updated_by] NVARCHAR(64),
    CONSTRAINT [settings_pkey] PRIMARY KEY CLUSTERED ([key])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [password_history_userId_created_at_idx] ON [dbo].[password_history]([userId], [created_at] DESC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_occurred_at_idx] ON [dbo].[audit_logs]([occurred_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_actor_id_occurred_at_idx] ON [dbo].[audit_logs]([actor_id], [occurred_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_resource_type_resource_id_idx] ON [dbo].[audit_logs]([resource_type], [resource_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_action_occurred_at_idx] ON [dbo].[audit_logs]([action], [occurred_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_correlation_id_idx] ON [dbo].[audit_logs]([correlation_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_checkpoints_kind_seq_idx] ON [dbo].[audit_checkpoints]([kind], [seq]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [retention_runs_started_at_idx] ON [dbo].[retention_runs]([started_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [approval_requests_status_created_at_idx] ON [dbo].[approval_requests]([status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [approval_requests_maker_id_created_at_idx] ON [dbo].[approval_requests]([maker_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [approval_requests_resource_type_resource_id_status_idx] ON [dbo].[approval_requests]([resource_type], [resource_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [approval_requests_expires_at_idx] ON [dbo].[approval_requests]([expires_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [notifications_recipient_id_deleted_at_archived_at_created_at_idx] ON [dbo].[notifications]([recipient_id], [deleted_at], [archived_at], [created_at] DESC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [notifications_recipient_id_read_at_idx] ON [dbo].[notifications]([recipient_id], [read_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [notifications_created_at_idx] ON [dbo].[notifications]([created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [reference_data_items_type_id_active_sort_order_idx] ON [dbo].[reference_data_items]([type_id], [active], [sort_order]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [User_deletedAt_idx] ON [dbo].[User]([deletedAt]);

-- AddForeignKey
ALTER TABLE [dbo].[password_history] ADD CONSTRAINT [password_history_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[audit_logs_truncate_guard] ADD CONSTRAINT [audit_logs_truncate_guard_audit_log_id_fkey] FOREIGN KEY ([audit_log_id]) REFERENCES [dbo].[audit_logs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_recipient_id_fkey] FOREIGN KEY ([recipient_id]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[notification_preferences] ADD CONSTRAINT [notification_preferences_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[reference_data_items] ADD CONSTRAINT [reference_data_items_type_id_fkey] FOREIGN KEY ([type_id]) REFERENCES [dbo].[reference_data_types]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tamper resistance for the audit trail (defence in depth next to the hash chain)
--   • UPDATE is allowed only to SEAL a row once (hash / prev_hash from NULL to a
--     value) without touching any other column.
--   • DELETE is allowed only inside a retention purge: the session flag
--     appcore.audit_purge = 'on' (sp_set_session_context) AND the exclusive
--     audit chain lock (sp_getapplock, owned by the same transaction).
--   • TRUNCATE is refused by SQL Server because audit_logs_truncate_guard holds a
--     foreign key to audit_logs (SQL Server fires no trigger on TRUNCATE).
-- A database owner can still drop the trigger: the HMAC chain detects that.
-- CREATE TRIGGER must start its own batch, hence EXEC.
-- ─────────────────────────────────────────────────────────────────────────────
EXEC(N'CREATE TRIGGER [dbo].[audit_logs_append_only] ON [dbo].[audit_logs]
AFTER UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted) RETURN;
  IF NOT EXISTS (SELECT 1 FROM inserted)
  BEGIN
    IF CAST(SESSION_CONTEXT(N''appcore.audit_purge'') AS NVARCHAR(8)) = N''on''
       AND APPLOCK_MODE(''public'', N''appcore_audit_chain'', ''Transaction'') = ''Exclusive'' RETURN;
    THROW 51001, ''audit_logs is append-only (DELETE rejected)'', 1;
  END;
  IF (SELECT COUNT(*) FROM inserted) <> (SELECT COUNT(*) FROM deleted)
     OR EXISTS (
       SELECT 1 FROM inserted i JOIN deleted d ON d.[id] = i.[id]
       WHERE NOT (
         d.[hash] IS NULL AND i.[hash] IS NOT NULL
         AND i.[seq] = d.[seq]
         AND i.[occurred_at] = d.[occurred_at]
         AND i.[action] = d.[action]
         AND i.[category] = d.[category]
         AND i.[outcome] = d.[outcome]
         AND EXISTS (
           SELECT i.[actor_id], i.[actor_username], i.[resource_type], i.[resource_id], i.[error_code],
                  i.[ip_address], i.[user_agent], i.[correlation_id], i.[metadata]
           INTERSECT
           SELECT d.[actor_id], d.[actor_username], d.[resource_type], d.[resource_id], d.[error_code],
                  d.[ip_address], d.[user_agent], d.[correlation_id], d.[metadata])
       ))
    THROW 51002, ''audit_logs is append-only (UPDATE rejected)'', 1;
END');

-- Roles the original application refused to delete are AppCore system roles.
-- (EXEC: the column was added in this batch, so the statement is compiled late.)
EXEC(N'UPDATE [dbo].[Role] SET [isSystem] = 1 WHERE [name] IN (N''Super Admin'', N''Admin'', N''Loan Provider'')');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
