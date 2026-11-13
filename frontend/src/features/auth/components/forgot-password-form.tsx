'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, MailCheck, MessageSquareText, Smartphone, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { describeError } from '@/shared/errors/error-messages';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/button';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/choice';
import { Alert } from '@/shared/ui/feedback';
import { Form, FormRootError, SubmitButton, TextField } from '@/shared/ui/form';
import { OtpInput } from '@/shared/ui/otp-input';
import { useForgotPassword, useVerifyResetCode } from '../hooks/use-auth';
import { ResetPasswordForm } from './reset-password-form';

type Channel = 'sms' | 'email';

/** Matches the backend's default cooldown between two reset messages (PASSWORD_RESET_COOLDOWN_MINUTES). */
const RESEND_AFTER_SECONDS = 120;

type Step =
  | { name: 'choose' }
  | { name: 'identify'; channel: Channel }
  | { name: 'code'; identifier: string }
  | { name: 'newPassword'; token: string }
  | { name: 'emailSent'; identifier: string };

/**
 * "Forgot password":
 *
 *   1. choose how to verify: SMS (primary) or e-mail (secondary)
 *   2. enter the phone number (or, for e-mail, the phone number or e-mail address)
 *   3. SMS   → type the 6-digit code → choose the new password on this page
 *      e-mail → "check your e-mail": the link opens /reset-password
 *
 * POST /api/auth/password/forgot, /verify-code and /reset (Next.js) → NestJS
 * /auth/password/*. The answers are the same whether or not the account
 * exists, so the screens never say that a message was actually sent.
 */
export function ForgotPasswordForm({
  credentialStorage,
}: Readonly<{ credentialStorage: 'block' | 'allow' }>) {
  const t = useTranslations('auth.forgot');
  const [step, setStep] = useState<Step>({ name: 'choose' });

  switch (step.name) {
    case 'choose':
      return <ChooseChannel onChoose={(channel) => setStep({ name: 'identify', channel })} />;
    case 'identify':
      return (
        <IdentifyAccount
          channel={step.channel}
          onBack={() => setStep({ name: 'choose' })}
          onSent={(identifier) =>
            setStep(
              step.channel === 'sms'
                ? { name: 'code', identifier }
                : { name: 'emailSent', identifier },
            )
          }
        />
      );
    case 'code':
      return (
        <EnterCode
          identifier={step.identifier}
          onVerified={(token) => setStep({ name: 'newPassword', token })}
          onUseEmail={() => setStep({ name: 'identify', channel: 'email' })}
        />
      );
    case 'newPassword':
      return <ResetPasswordForm token={step.token} credentialStorage={credentialStorage} />;
    case 'emailSent':
      return (
        <div className="space-y-5">
          <Alert tone="success" title={t('sentTitle')}>
            {t('sentBody', { identifier: step.identifier })}
          </Alert>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <MailCheck className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden />
            {t('sentHint')}
          </p>
          <BackToSignIn label={t('backToSignIn')} />
        </div>
      );
  }
}

/** Step 1: SMS (recommended) or e-mail. */
function ChooseChannel({ onChoose }: Readonly<{ onChoose: (channel: Channel) => void }>) {
  const t = useTranslations('auth.forgot');
  const [channel, setChannel] = useState<Channel>('sms');
  const options: { value: Channel; icon: typeof Smartphone; title: string; hint: string }[] = [
    { value: 'sms', icon: Smartphone, title: t('methodSms'), hint: t('methodSmsHint') },
    { value: 'email', icon: Mail, title: t('methodEmail'), hint: t('methodEmailHint') },
  ];

  return (
    <form
      method="post"
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onChoose(channel);
      }}
    >
      <p className="text-center text-sm text-muted-foreground">{t('intro')}</p>
      <RadioGroup
        value={channel}
        onValueChange={(v) => setChannel(v as Channel)}
        aria-label={t('methodLabel')}
        className="gap-3"
      >
        {options.map(({ value, icon: Icon, title, hint }) => (
          <label
            key={value}
            htmlFor={`reset-${value}`}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-control border p-3.5 transition-colors',
              channel === value
                ? 'border-primary bg-primary-soft/40'
                : 'border-border hover:bg-muted/50',
            )}
          >
            <RadioGroupItem id={`reset-${value}`} value={value} className="mt-1" />
            <Icon className="mt-0.5 size-5 shrink-0 text-secondary" aria-hidden />
            <span className="space-y-0.5">
              <span className="flex items-center gap-2 text-sm font-semibold">
                {title}
                {value === 'sms' ? (
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-text">
                    {t('recommended')}
                  </span>
                ) : null}
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      <Button type="submit" className="h-10 w-full">
        {t('continue')}
      </Button>
      <BackToSignIn label={t('backToSignIn')} />
    </form>
  );
}

/** Step 2: the account to recover. */
function IdentifyAccount({
  channel,
  onBack,
  onSent,
}: Readonly<{ channel: Channel; onBack: () => void; onSent: (identifier: string) => void }>) {
  const t = useTranslations('auth.forgot');
  const tc = useTranslations('common');
  const forgot = useForgotPassword();
  const sms = channel === 'sms';

  const schema = z.object({
    identifier: z
      .string()
      .trim()
      .min(1, sms ? t('phoneRequired') : t('required'))
      .max(254),
  });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { identifier: '' },
  });

  return (
    <div className="space-y-5">
      <p className="text-center text-sm text-muted-foreground">
        {sms ? t('smsIntro') : t('emailIntro')}
      </p>
      <Form
        form={form}
        onSubmit={async ({ identifier }) => {
          await forgot.mutateAsync({ identifier, channel });
          onSent(identifier);
        }}
        className="space-y-4"
      >
        <TextField<Values>
          name="identifier"
          label={sms ? t('phone') : t('identifier')}
          placeholder={sms ? t('phonePlaceholder') : t('identifierPlaceholder')}
          autoComplete={sms ? 'tel' : 'username'}
          inputMode={sms ? 'tel' : undefined}
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          className="[&_input]:h-10"
          startAdornment={
            sms ? (
              <Smartphone className="text-secondary opacity-80" />
            ) : (
              <UserRound className="text-secondary opacity-80" />
            )
          }
        />
        <FormRootError referenceLabel={tc('reference')} />
        <SubmitButton className="h-10 w-full">{sms ? t('submitSms') : t('submit')}</SubmitButton>
      </Form>
      <p className="text-center text-[13px]">
        <button
          type="button"
          onClick={onBack}
          className="font-semibold text-secondary hover:underline"
        >
          {t('changeMethod')}
        </button>
      </p>
    </div>
  );
}

/** Step 3 (SMS): the 6-digit code, with a resend once the cooldown is over. */
function EnterCode({
  identifier,
  onVerified,
  onUseEmail,
}: Readonly<{
  identifier: string;
  onVerified: (token: string) => void;
  onUseEmail: () => void;
}>) {
  const t = useTranslations('auth.forgot');
  const te = useTranslations('errors');
  const verify = useVerifyResetCode();
  const resend = useForgotPassword();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [wait, setWait] = useState(RESEND_AFTER_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = (value = code) => {
    if (!/^\d{6}$/.test(value)) {
      setError(t('codeIncomplete'));
      return;
    }
    setError(null);
    verify.mutate(
      { identifier, code: value },
      {
        onSuccess: ({ token }) => onVerified(token),
        onError: (err) => {
          setCode('');
          setError(
            isApiClientError(err) && err.code === 'AUTH_PASSWORD_RESET_CODE_INVALID'
              ? t('codeWrong')
              : describeError(err, te).message,
          );
        },
      },
    );
  };

  return (
    <form
      // POST: before hydration a native GET would put the code in the URL.
      method="post"
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-text">
          <MessageSquareText className="size-6" aria-hidden />
        </span>
        <p className="text-sm font-semibold">{t('codeTitle')}</p>
        <p className="text-sm text-muted-foreground">{t('codeBody', { identifier })}</p>
      </div>

      {error ? <Alert tone="danger" title={error} /> : null}
      {resent && !error ? <Alert tone="success" title={t('resent')} /> : null}

      <OtpInput
        value={code}
        onChange={setCode}
        onComplete={(v) => submit(v)}
        disabled={verify.isPending}
        invalid={!!error}
        autoFocus
        aria-label={t('codeLabel')}
      />

      <Button
        type="submit"
        size="lg"
        className="w-full"
        loading={verify.isPending}
        disabled={code.length !== 6}
      >
        {t('verify')}
      </Button>

      <div className="space-y-2 text-center text-[13px]">
        <p>
          {wait > 0 ? (
            <span className="text-muted-foreground">{t('resendIn', { seconds: wait })}</span>
          ) : (
            <button
              type="button"
              className="font-semibold text-secondary hover:underline disabled:opacity-60"
              disabled={resend.isPending}
              onClick={() =>
                resend.mutate(
                  { identifier, channel: 'sms' },
                  {
                    onSuccess: () => {
                      setError(null);
                      setCode('');
                      setResent(true);
                      setWait(RESEND_AFTER_SECONDS);
                    },
                    onError: (err) => setError(describeError(err, te).message),
                  },
                )
              }
            >
              {t('resend')}
            </button>
          )}
        </p>
        <p>
          <button
            type="button"
            onClick={onUseEmail}
            className="font-semibold text-secondary hover:underline"
          >
            {t('useEmailInstead')}
          </button>
        </p>
      </div>
      <BackToSignIn label={t('backToSignIn')} />
    </form>
  );
}

export function BackToSignIn({ label }: Readonly<{ label: string }>) {
  return (
    <p className="text-center text-[13px]">
      <Link href="/login" className="font-semibold text-secondary hover:underline">
        {label}
      </Link>
    </p>
  );
}
