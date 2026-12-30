import { CircleAlert, CircleCheck, Clock } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { serverTextKey } from '@/shared/gebeya/lib/server-text';
import { Button } from '@/shared/ui/button';
import type { YagoutCheckoutView } from '../types';

/**
 * How a payment stands, for a customer YagoutPay brought back with no order page
 * to land on: a Telegram customer pays in an external browser, with no session
 * there. It reads the recorded result, never anything the URL says.
 */
export async function CheckoutResult({
  view,
  telegramUrl,
}: Readonly<{ view: YagoutCheckoutView | null; telegramUrl: string | null }>) {
  const t = await getTranslations('storefront.yagout');
  const tServer = await getTranslations('gebeya.serverText');
  const reason = view?.message ? serverTextKey(view.message) : undefined;

  let icon = <Clock className="h-8 w-8 text-sky-600" aria-hidden />;
  let title = t('waitingTitle');
  let text = t('waitingText');
  if (!view) {
    icon = <CircleAlert className="h-8 w-8 text-amber-600" aria-hidden />;
    title = t('unknownTitle');
    text = t('unknownText');
  } else if (view.state === 'PAID') {
    icon = <CircleCheck className="h-8 w-8 text-emerald-600" aria-hidden />;
    title = t('paidTitle');
    text = t('paidText', { amount: formatEtb(view.amount), order: view.orderRef });
  } else if (view.state === 'FAILED') {
    icon = <CircleAlert className="h-8 w-8 text-red-600" aria-hidden />;
    title = t('failedTitle');
    text = t('failedText');
  }

  return (
    <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
      <div className="flex justify-center">{icon}</div>
      <h1 className="mt-4 text-xl font-bold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
      {view?.message ? (
        <p className="mt-2 text-sm text-red-700">{reason ? tServer(reason) : view.message}</p>
      ) : null}
      {view?.orderPath ? (
        <Button asChild className="mt-6 w-full">
          <Link href={view.orderPath}>{t('backToOrder')}</Link>
        </Button>
      ) : null}
      {view && !view.orderPath ? (
        telegramUrl ? (
          <Button asChild className="mt-6 w-full">
            <a href={telegramUrl}>{t('backToTelegram')}</a>
          </Button>
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">{t('closePage')}</p>
        )
      ) : null}
    </div>
  );
}
