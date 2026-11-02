'use client';

import { useState } from 'react';
import { CheckCircle2, Gift, Loader2, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { btn, card, ToneIcon } from '@/features/borrower-portal/components/mini/ui';
import { useApplyReferralCode, useReferralStatus } from '../../hooks/use-earn';
import { messageOf } from '../../lib/customer';

/**
 * "Have a referral code?" in the mini app. Shows only while the customer can
 * still use a code (not referred yet and, for new-customer programs, no loan
 * or order yet); closing it hides it until the next visit.
 */
export function ReferralCodeCard({ className }: Readonly<{ className?: string }>) {
  const { data: status } = useReferralStatus();
  const apply = useApplyReferralCode();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [invitedBy, setInvitedBy] = useState<string | null>(null);

  const submit = () => {
    if (!code.trim() || apply.isPending) return;
    setError(null);
    apply.mutate(code, {
      onSuccess: (result) => setInvitedBy(result.affiliateName ?? ''),
      onError: (e) => setError(messageOf(e, 'Could not apply the code. Please try again.')),
    });
  };

  if (invitedBy !== null) {
    return (
      <div
        role="status"
        className={cn(
          'mini-rise flex items-center gap-3 rounded-3xl bg-emerald-50 p-4 text-sm text-emerald-800 ring-1 ring-inset ring-emerald-600/15',
          className,
        )}
      >
        <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
        <span>Referral code applied{invitedBy ? `. You were invited by ${invitedBy}.` : '.'}</span>
      </div>
    );
  }

  if (!status?.canEnterCode || dismissed) return null;

  return (
    <div className={cn(card, 'mini-rise p-4', className)}>
      <div className="flex items-center gap-3">
        <ToneIcon tone="brand">
          <Gift className="h-[18px] w-[18px]" />
        </ToneIcon>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block text-[15px] font-semibold text-stone-900">
            Have a referral code?
          </span>
          <span className="block text-[13px] text-stone-500">
            Enter the code a friend or an agent gave you.
          </span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Hide"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {open && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="Enter code"
              aria-label="Referral code"
              maxLength={20}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="h-12 min-w-0 flex-1 rounded-full border border-stone-200 bg-stone-50 px-4 font-mono text-[15px] uppercase tracking-widest text-stone-900 outline-none placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-shop-deep focus:bg-white focus:ring-2 focus:ring-shop/30"
            />
            <button
              type="submit"
              className={cn(btn.primary, 'px-5')}
              disabled={apply.isPending || !code.trim()}
            >
              {apply.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Apply'}
            </button>
          </div>
          {error && (
            <p role="alert" className="px-1 text-sm text-red-600">
              {error}
            </p>
          )}
          <p className="px-1 text-xs text-stone-500">
            You can use only one referral code, and it can&apos;t be changed later.
          </p>
        </form>
      )}
    </div>
  );
}
