import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { loadYagoutHandoff } from '@/features/yagout-checkout/api/yagout-checkout.routes';
import { CheckoutHandoff } from '@/features/yagout-checkout/components/checkout-handoff';
import { BlankLayout } from '@/shared/layouts/layouts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.yagout');
  return { title: t('handoffTitle') };
}

/**
 * Takes the customer to YagoutPay's page. The web shop links here, and the
 * Telegram Mini App opens it in an external browser. That one has no session, so
 * the unguessable reference in the address is all that identifies the payment.
 *
 * A page that sends the browser on, and not a redirect: a web server in front of
 * this one may put its own host into redirects to other sites, as IIS does with
 * Application Request Routing's "Reverse rewrite host in response headers".
 * Customers then ended up on our sign-in page instead of YagoutPay's.
 */
export default async function YagoutHandoffPage({
  params,
}: Readonly<{ params: Promise<{ ref: string }> }>) {
  const { ref } = await params;
  const handoff = await loadYagoutHandoff(ref);
  if ('path' in handoff) redirect(handoff.path);
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <BlankLayout>
      <CheckoutHandoff
        url={handoff.url}
        amount={handoff.view.amount}
        merchantName={handoff.view.merchantName}
        nonce={nonce}
      />
    </BlankLayout>
  );
}
