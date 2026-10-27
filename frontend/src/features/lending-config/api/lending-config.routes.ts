import { staffForward } from '@/features/gebeya-core/api/forward';
import { bodyId, bodyWithout, noQuery, queryId } from '@/features/gebeya-core/api/targets';

/**
 * Route handlers for providers, products, tax and the disbursement switch —
 * re-exported by the thin files under app/api. Where the original route read
 * the provider / product id from the query or body, it moves into the path.
 */

/** /api/providers — the caller's providers with their products. */
export const providers = staffForward('/lending/providers');

/** /api/tax */
export const taxes = staffForward('/lending/taxes');

/** /api/settings/disbursement-control (GET, PUT { enabled }) */
export const disbursementControl = staffForward('/lending/disbursement-control');

/** /api/settings/products (PUT { id, ...fields }: the status toggle) */
export const products = staffForward((call) => ({
  path: `/lending/products/${bodyId(call, 'id', 'Product ID is required')}`,
  body: bodyWithout(call, 'id'),
}));

/** /api/settings/products/eligibility-filter?productId= (DELETE) */
export const eligibilityFilter = staffForward((call) => ({
  path: `/lending/products/${queryId(call, 'productId', 'Product ID is required')}/eligibility-filter`,
  query: noQuery(),
}));

/** /api/settings/products/loan-cycle?productId= */
export const loanCycle = staffForward((call) => ({
  path: `/lending/products/${queryId(call, 'productId', 'Product ID is required')}/loan-cycle`,
  query: noQuery(),
}));

/** /api/settings/terms?providerId= */
export const terms = staffForward((call) => ({
  path: `/lending/providers/${queryId(call, 'providerId', 'Provider ID is required')}/terms`,
  query: noQuery(),
}));

/** /api/settings/delivery-agreement (GET ?providerId=, POST { providerId, content }) */
export const deliveryAgreement = staffForward((call) =>
  call.method === 'POST'
    ? {
        path: `/lending/providers/${bodyId(call, 'providerId', 'Provider ID is required')}/delivery-agreement`,
        body: bodyWithout(call, 'providerId'),
      }
    : {
        path: `/lending/providers/${queryId(call, 'providerId', 'Provider ID is required')}/delivery-agreement`,
        query: noQuery(),
      },
);
