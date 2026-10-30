'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import type { YagoutCheckoutForm } from '../types';

/** If we are still here by then, the automatic submit did not take. */
const STALLED_AFTER_MS = 5_000;

/**
 * Posts the customer to YagoutPay. YagoutPay takes this request only as a form
 * posted by the customer's browser from a domain registered with it, never as
 * a call from our server.
 *
 * The button is no mere fallback: a customer who comes back to this page (the
 * browser's back button) must have a way forward rather than a stalled page.
 */
export function CheckoutHandoff({
  form,
  amount,
  merchantName,
}: Readonly<{ form: YagoutCheckoutForm; amount: string; merchantName: string }>) {
  const t = useTranslations('storefront.yagout');
  const formRef = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStalled(true), STALLED_AFTER_MS);
    if (!submitted.current) {
      submitted.current = true;
      formRef.current?.submit();
    }
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{merchantName}</p>
      <p className="mt-2 text-3xl font-bold">{amount}</p>
      <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-foreground">
        {stalled ? null : <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {stalled ? t('handoffStalled') : t('handoffText')}
      </p>
      <form
        ref={formRef}
        method="POST"
        action={form.postUrl}
        encType="application/x-www-form-urlencoded"
        className="mt-6"
      >
        <input type="hidden" name="me_id" value={form.fields.me_id} />
        <input type="hidden" name="merchant_request" value={form.fields.merchant_request} />
        <input type="hidden" name="hash" value={form.fields.hash} />
        <Button type="submit" className="w-full">
          {t('continue')}
        </Button>
      </form>
    </div>
  );
}
