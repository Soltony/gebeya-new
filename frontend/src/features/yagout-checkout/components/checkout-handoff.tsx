import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { Button } from '@/shared/ui/button';

const LINK_ID = 'to-yagoutpay';

/**
 * Follows the link as soon as the browser has read it, without waiting for the
 * rest of the page. `replace`, so that the back button leads to the shop and not
 * to this page, which would only send the customer on again.
 */
export const GO_ON_SCRIPT = `location.replace(document.getElementById('${LINK_ID}').href)`;

/**
 * Seen for the moment it takes YagoutPay's page to load. The button is there for
 * a browser that does not go on by itself.
 */
export function CheckoutHandoff({
  url,
  amount,
  merchantName,
  nonce,
}: Readonly<{ url: string; amount: number; merchantName: string; nonce?: string }>) {
  const t = useTranslations('storefront');
  return (
    <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
      <div className="flex justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
      </div>
      <p className="mt-4 text-sm font-medium text-muted-foreground">{merchantName}</p>
      <p className="mt-2 text-3xl font-bold">{formatEtb(amount)}</p>
      <p className="mt-4 text-sm text-muted-foreground">{t('yagout.handoffText')}</p>
      <Button asChild className="mt-6 w-full">
        <a id={LINK_ID} href={url}>
          {t('payment.yagoutContinue')}
        </a>
      </Button>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: GO_ON_SCRIPT }} />
    </div>
  );
}
