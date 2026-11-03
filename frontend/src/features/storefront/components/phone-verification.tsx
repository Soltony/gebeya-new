'use client';

import { FlaskConical, Loader2, MessageSquareText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { normalizeEthiopianPhone } from '@/shared/gebeya/lib/phone';
import { cn } from '@/shared/lib/cn';
import { OtpInput } from '@/shared/ui/otp-input';
import { useRequestCode, useVerifyCode } from '../hooks/use-storefront';
import { useBrowseMemory } from '../lib/browse-memory';
import { formatPhone, groupLocalDigits } from '../lib/format';
import { retryAfter, storeErrorMessage } from '../lib/store-errors';
import { buttonClass } from './ui';

const CODE_LENGTH = 6;

/** The Ethiopian flag, drawn (flag emoji show as letters on Windows). */
function EthiopiaFlag() {
  return (
    <svg
      viewBox="0 0 24 16"
      className="h-3.5 w-5 shrink-0 overflow-hidden rounded-[2px]"
      aria-hidden
    >
      <rect width="24" height="16" fill="#DA121A" />
      <rect width="24" height="10.67" fill="#FCDD09" />
      <rect width="24" height="5.33" fill="#078930" />
      <circle cx="12" cy="8" r="3.6" fill="#0F47AF" />
      <path
        d="M12 5l.7 2 2.15.07-1.71 1.3.62 2.06L12 9.2l-1.76 1.23.62-2.06-1.71-1.3 2.15-.07z"
        fill="#FCDD09"
      />
    </svg>
  );
}

/** Lets the browser fill the code from the SMS (WebOTP, Android): its last line names this site. */
function useWebOtp(active: boolean, onCode: (code: string) => void) {
  const latest = useRef(onCode);
  useEffect(() => {
    latest.current = onCode;
  });
  useEffect(() => {
    if (!active || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const abort = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ['sms'] }, signal: abort.signal } as CredentialRequestOptions)
      .then((credential) => {
        const code = (credential as { code?: string } | null)?.code;
        if (code) latest.current(code);
      })
      .catch(() => {
        // Dismissed, unsupported or aborted: the customer types the code.
      });
    return () => abort.abort();
  }, [active]);
}

/**
 * The web shop's sign-in, met at checkout (or to see orders): the customer's
 * mobile number, then the 6-digit code texted to it. Verifying starts the
 * shopper session; the number is remembered in this browser for next time.
 */
export function PhoneVerification({
  onVerified,
  autoFocus,
  className,
  note,
}: Readonly<{
  onVerified?: (phone: string) => void;
  autoFocus?: boolean;
  className?: string;
  /** The small print under the button (default: what the shop uses the number for). */
  note?: string;
}>) {
  const t = useTranslations('storefront');
  const inputId = useId();
  const lastPhone = useBrowseMemory((s) => s.lastPhone);
  const rememberPhone = useBrowseMemory((s) => s.rememberPhone);
  const requestCode = useRequestCode();
  const verify = useVerifyCode();

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [local, setLocal] = useState('');
  const [touched, setTouched] = useState(false);
  const [code, setCode] = useState('');
  // Development SMS bypass: the backend hands the code over because no SMS went out.
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Returning customers find their number filled in (once storage has loaded).
  useEffect(() => {
    if (lastPhone && !touched) setLocal(groupLocalDigits(lastPhone));
  }, [lastPhone, touched]);

  useEffect(() => {
    if (step !== 'code') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);

  const phone = normalizeEthiopianPhone(local.replace(/\D/g, ''));
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!phone) {
      setError(t('auth.invalidPhone'));
      return;
    }
    setError(null);
    try {
      const sent = await requestCode.mutateAsync(phone);
      setResendAt(Date.now() + sent.resendInSeconds * 1000);
      setNow(Date.now());
      setDevCode(sent.devCode ?? null);
      setCode(sent.devCode ?? '');
      setStep('code');
    } catch (err) {
      const wait = retryAfter(err);
      if (wait && wait <= 60) {
        // A code went out moments ago (another tab, a reload): it is still good.
        setResendAt(Date.now() + wait * 1000);
        setNow(Date.now());
        setStep('code');
      } else {
        setError(storeErrorMessage(err, t));
      }
    }
  };

  const submit = async (value: string) => {
    if (!phone || value.length !== CODE_LENGTH || verify.isPending) return;
    setError(null);
    try {
      const { phone: verified } = await verify.mutateAsync({ phone, code: value });
      rememberPhone(verified);
      onVerified?.(verified);
    } catch (err) {
      setError(storeErrorMessage(err, t));
      setCode('');
      const reason =
        isApiClientError(err) && err.details && !Array.isArray(err.details)
          ? err.details.reason
          : null;
      // An expired or discarded code: a new one can be requested right away.
      if (reason === 'EXPIRED' || reason === 'LOCKED') setResendAt(0);
    }
  };

  useWebOtp(step === 'code', (otp) => {
    setCode(otp);
    void submit(otp);
  });

  if (step === 'code' && phone) {
    return (
      <div className={cn('space-y-4', className)}>
        <div className="flex items-start gap-3 rounded-2xl bg-shop-soft/70 p-3.5 text-sm text-stone-800">
          <MessageSquareText className="mt-0.5 h-5 w-5 shrink-0 text-shop-deep" />
          <p>
            {t('auth.codeSentTo', { phone: formatPhone(phone) })}{' '}
            <button
              type="button"
              className="font-semibold text-secondary underline-offset-4 hover:underline"
              onClick={() => {
                setStep('phone');
                setError(null);
              }}
            >
              {t('auth.editNumber')}
            </button>
          </p>
        </div>

        {devCode ? (
          <p
            role="note"
            className="flex items-start gap-2 rounded-2xl border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {t('auth.devCode')}{' '}
              <span className="font-mono font-bold tracking-widest" dir="ltr">
                {devCode}
              </span>
            </span>
          </p>
        ) : null}

        <div className="flex justify-center" dir="ltr">
          <OtpInput
            value={code}
            onChange={(value) => {
              setCode(value);
              if (error) setError(null);
            }}
            onComplete={(value) => void submit(value)}
            length={CODE_LENGTH}
            autoFocus
            invalid={!!error}
            disabled={verify.isPending}
            aria-label={t('auth.codeLabel')}
          />
        </div>

        {error ? (
          <p role="alert" className="text-center text-sm font-medium text-red-600">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          className={cn(buttonClass.primary, 'w-full')}
          disabled={code.length !== CODE_LENGTH || verify.isPending}
          onClick={() => void submit(code)}
        >
          {verify.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t('auth.verify')}
        </button>

        <p className="text-center text-sm text-stone-500" aria-live="polite">
          {waitSeconds > 0 ? (
            t('auth.resendIn', { seconds: waitSeconds })
          ) : (
            <button
              type="button"
              className="font-semibold text-secondary underline-offset-4 hover:underline disabled:opacity-50"
              onClick={() => void send()}
              disabled={requestCode.isPending}
            >
              {t('auth.resend')}
            </button>
          )}
        </p>
      </div>
    );
  }

  const showInvalid = touched && local.replace(/\D/g, '').length >= 9 && !phone;
  return (
    <form onSubmit={(e) => void send(e)} className={cn('space-y-3', className)} noValidate>
      <label htmlFor={inputId} className="block text-sm font-medium text-stone-800">
        {t('auth.phoneLabel')}
      </label>
      <div
        className={cn(
          'flex items-center overflow-hidden rounded-2xl border bg-white transition focus-within:border-shop-deep focus-within:ring-4 focus-within:ring-shop/25',
          showInvalid || error ? 'border-red-400' : 'border-stone-300',
        )}
        dir="ltr"
      >
        <span className="flex h-12 items-center gap-2 border-r border-stone-200 bg-stone-50 px-3 text-sm font-semibold text-stone-700">
          <EthiopiaFlag />
          +251
        </span>
        <input
          id={inputId}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          autoFocus={autoFocus}
          placeholder={t('auth.phonePlaceholder')}
          value={local}
          onChange={(e) => {
            setTouched(true);
            setLocal(groupLocalDigits(e.target.value));
            if (error) setError(null);
          }}
          aria-invalid={showInvalid || !!error}
          aria-describedby={`${inputId}-note`}
          className="h-12 min-w-0 flex-1 bg-transparent px-3 text-base tracking-wider text-stone-900 outline-none placeholder:text-stone-400"
        />
      </div>
      {error || showInvalid ? (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error ?? t('auth.invalidPhone')}
        </p>
      ) : null}
      <button
        type="submit"
        className={cn(buttonClass.primary, 'w-full')}
        disabled={!phone || requestCode.isPending}
      >
        {requestCode.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t('auth.sendCode')}
      </button>
      <p id={`${inputId}-note`} className="text-xs leading-relaxed text-stone-500">
        {note ?? t('auth.smsNote')}
      </p>
    </form>
  );
}
