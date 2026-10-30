import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { loadYagoutCheckout } from '@/features/yagout-checkout/api/yagout-checkout.routes';
import { CheckoutHandoff } from '@/features/yagout-checkout/components/checkout-handoff';
import { CheckoutResult } from '@/features/yagout-checkout/components/checkout-result';
import { env } from '@/infrastructure/config/env';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { BlankLayout } from '@/shared/layouts/layouts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.yagout');
  return { title: t('handoffTitle') };
}

/**
 * Takes the customer to YagoutPay. The web shop comes here from the Pay button;
 * the Telegram Mini App opens it in an external browser, which has no session,
 * so the unguessable reference in the URL is all that identifies the payment.
 */
export default async function YagoutHandoffPage({
  params,
}: Readonly<{ params: Promise<{ ref: string }> }>) {
  const { ref } = await params;
  const view = await loadYagoutCheckout(ref);
  const bot = env().TELEGRAM_BOT_USERNAME;
  return (
    <BlankLayout>
      {view?.form ? (
        <CheckoutHandoff
          form={view.form}
          amount={formatEtb(view.amount)}
          merchantName={view.merchantName}
        />
      ) : (
        // Nothing to pay here (any more): say how it stands instead of posting.
        <CheckoutResult view={view} telegramUrl={bot ? `https://t.me/${bot}` : null} />
      )}
    </BlankLayout>
  );
}
