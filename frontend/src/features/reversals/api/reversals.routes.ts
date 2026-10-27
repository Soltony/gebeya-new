import { staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for reversals — re-exported by the thin files under app/api. */

/** /api/reversals */
export const reversals = staffForward('/reversals');

/** /api/reversals/reverse */
export const reverse = staffForward('/reversals/reverse');

/** /api/reversals/cancel */
export const cancel = staffForward('/reversals/cancel');
