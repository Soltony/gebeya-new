'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Pencil, UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch, type FieldPath, type FieldValues } from 'react-hook-form';
import { ApprovalNotice } from '@/features/approvals/components/approval-notice';
import { useSaveFeedback } from '@/shared/hooks/use-save-feedback';
import { usePasswordPolicy } from '@/features/auth/hooks/use-auth';
import { SelectField } from '@/shared/ui/form-fields';
import {
  Form,
  FormActions,
  FormGrid,
  FormRootError,
  SubmitButton,
  TextField,
} from '@/shared/ui/form';
import { Button } from '@/shared/ui/button';
import { FormSurface } from '@/shared/ui/form-surface';
import { usePasswordIssueTranslator } from '@/shared/ui/password-checklist';
import { PasswordField } from '@/shared/ui/password-field';
import { RecordPickerField } from '@/shared/ui/record-picker';
import { toast } from '@/shared/ui/toaster';
import { useCreateUser, useUpdateUser } from '../hooks/use-users';
import {
  createUserFormSchema,
  updateUserFormSchema,
  type CreateUserFormInput,
  type CreateUserFormValues,
  type UpdateUserFormInput,
  type UpdateUserFormValues,
} from '../schemas';
import type { User } from '../types';

/**
 * Create / edit a user — a modal or side panel per `ui.forms` (form id "users").
 * Server errors (duplicates, stale version, validation) map onto the form automatically.
 * Gebeya: the phone number is the sign-in name, each account holds one role and
 * may belong to a loan provider, a merchant and a branch (as on Access Control).
 */
export function UserFormDialog({
  open,
  onOpenChange,
  user,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User | null;
}>) {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const editing = !!user;

  return (
    <FormSurface
      id="users"
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      icon={editing ? <Pencil /> : <UserPlus />}
      title={editing ? t('form.editTitle') : t('form.createTitle')}
      description={editing ? user.username : t('form.createDescription')}
    >
      {editing ? (
        <EditForm user={user} onDone={() => onOpenChange(false)} cancelLabel={tc('cancel')} />
      ) : (
        <CreateForm onDone={() => onOpenChange(false)} cancelLabel={tc('cancel')} />
      )}
    </FormSurface>
  );
}

/** The role (one per account), the loan provider, merchant and branch pickers. */
function AffiliationFields<T extends FieldValues>() {
  const t = useTranslations('users');
  const field = (name: string) => name as FieldPath<T>;
  return (
    <>
      <RecordPickerField<T>
        name={field('role')}
        label={t('fields.role')}
        required
        source="roles"
        placeholder={t('form.rolePlaceholder')}
        searchPlaceholder={t('form.rolesSearch')}
      />
      <RecordPickerField<T>
        name={field('loanProviderId')}
        label={t('fields.provider')}
        description={t('form.providerHint')}
        source="loan-providers"
        clearable
        placeholder={t('form.none')}
      />
      <RecordPickerField<T>
        name={field('merchantId')}
        label={t('fields.merchant')}
        description={t('form.merchantHint')}
        source="merchants"
        clearable
        placeholder={t('form.none')}
      />
      <RecordPickerField<T>
        name={field('branchCode')}
        label={t('fields.branch')}
        source="branches"
        clearable
        placeholder={t('form.none')}
      />
    </>
  );
}

function CreateForm({
  onDone,
  cancelLabel,
}: Readonly<{ onDone: () => void; cancelLabel: string }>) {
  const t = useTranslations('users');
  const create = useCreateUser();
  const policy = usePasswordPolicy();
  const translateIssue = usePasswordIssueTranslator();
  const idempotencyKey = useRef(crypto.randomUUID());
  const form = useForm<CreateUserFormInput, unknown, CreateUserFormValues>({
    resolver: zodResolver(createUserFormSchema(t, policy.data)),
    defaultValues: {
      fullName: '',
      phoneNumber: '',
      email: '',
      password: '',
      confirmPassword: '',
      role: '',
      loanProviderId: '',
      merchantId: '',
      branchCode: '',
    },
  });

  const [phoneNumber, fullName, email, password, confirmPassword] = useWatch({
    control: form.control,
    name: ['phoneNumber', 'fullName', 'email', 'password', 'confirmPassword'],
  });
  const passwordsMatch = !!password && password === confirmPassword;

  return (
    <Form
      form={form}
      translateIssue={translateIssue}
      onSubmit={async (values) => {
        // The confirmation is checked by the form schema only; it is never sent.
        await create.mutateAsync({ ...values, idempotencyKey: idempotencyKey.current });
        toast.success(t('toast.created', { name: values.fullName }));
        onDone();
      }}
    >
      <FormGrid columns={2}>
        <TextField<CreateUserFormInput>
          name="fullName"
          label={t('fields.fullName')}
          required
          autoFocus
        />
        <TextField<CreateUserFormInput>
          name="phoneNumber"
          label={t('fields.phone')}
          description={t('form.phoneHint')}
          required
          autoComplete="off"
          placeholder="0912345678"
        />
        <TextField<CreateUserFormInput>
          name="email"
          label={t('fields.email')}
          type="email"
          required
        />
        <AffiliationFields<CreateUserFormInput> />
        <PasswordField<CreateUserFormInput>
          name="password"
          label={t('fields.password')}
          required
          purpose="new"
          rules={policy.data}
          personal={[phoneNumber, fullName, email]}
        />
        <PasswordField<CreateUserFormInput>
          name="confirmPassword"
          label={t('fields.confirmPassword')}
          required
          purpose="new"
          description={
            passwordsMatch ? (
              <span className="flex items-center gap-1 font-medium text-success">
                <Check className="size-3.5" aria-hidden /> {t('form.passwordsMatch')}
              </span>
            ) : undefined
          }
        />
      </FormGrid>
      <FormRootError />
      <FormActions>
        <Button type="button" variant="outline" onClick={onDone}>
          {cancelLabel}
        </Button>
        <SubmitButton>{t('form.create')}</SubmitButton>
      </FormActions>
    </Form>
  );
}

function EditForm({
  user,
  onDone,
  cancelLabel,
}: Readonly<{
  user: User;
  onDone: () => void;
  cancelLabel: string;
}>) {
  const t = useTranslations('users');
  const update = useUpdateUser();
  const feedback = useSaveFeedback();
  const [reason, setReason] = useState('');
  const form = useForm<UpdateUserFormInput, unknown, UpdateUserFormValues>({
    resolver: zodResolver(updateUserFormSchema(t)),
    defaultValues: {
      version: user.version,
      fullName: user.fullName,
      email: user.email,
      phoneNumber: user.phoneNumber ?? user.username,
      branchCode: user.branchCode ?? '',
      loanProviderId: user.loanProviderId ?? '',
      merchantId: user.merchantId ?? '',
      status: user.status === 'PENDING_ACTIVATION' ? 'ACTIVE' : user.status,
      role: user.roles[0] ?? '',
    },
  });
  useEffect(() => form.setValue('version', user.version), [user.version, form]);

  return (
    <Form
      form={form}
      onSubmit={async (values) => {
        const result = await update.mutateAsync({ id: user.id, input: values, reason });
        feedback(result, t('toast.updated', { name: values.fullName }));
        onDone();
      }}
    >
      <FormGrid columns={2}>
        <TextField<UpdateUserFormInput> name="fullName" label={t('fields.fullName')} required />
        <TextField<UpdateUserFormInput>
          name="phoneNumber"
          label={t('fields.phone')}
          description={t('form.phoneHint')}
          required
        />
        <TextField<UpdateUserFormInput>
          name="email"
          label={t('fields.email')}
          type="email"
          required
        />
        <SelectField<UpdateUserFormInput>
          name="status"
          label={t('fields.status')}
          required
          options={(['ACTIVE', 'LOCKED', 'DISABLED'] as const).map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
        />
        <AffiliationFields<UpdateUserFormInput> />
      </FormGrid>
      <ApprovalNotice action="users.update" reason={reason} onReasonChange={setReason} />
      <FormRootError />
      <FormActions>
        <Button type="button" variant="outline" onClick={onDone}>
          {cancelLabel}
        </Button>
        <SubmitButton>{t('form.save')}</SubmitButton>
      </FormActions>
    </Form>
  );
}
