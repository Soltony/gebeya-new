import { relayRoute } from '@/features/gebeya-core/api/relay';

/** NIB USSD push payments: the bank's callback and our public key (public URLs, original contract). */

/** /api/nib-push/callback */
export const callback = relayRoute({ to: '/nib-push/callback' });

/** /api/nib-push/public-key */
export const publicKey = relayRoute({ to: '/nib-push/public-key' });
