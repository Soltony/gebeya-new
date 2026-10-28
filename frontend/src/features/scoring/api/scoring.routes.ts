import { staffForward } from '@/features/gebeya-core/api/forward';
import { noQuery, queryId } from '@/features/gebeya-core/api/targets';

/**
 * Route handlers for the scoring engine and data provisioning — re-exported by
 * the thin files under app/api (original paths; ids move from query / body
 * into the backend path). Data types, uploads and scoring rules change through
 * /api/settings/pending-changes (maker–checker) only.
 */

/** /api/scoring-history?providerId= */
export const scoringHistory = staffForward((call) => ({
  path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/history`,
  query: noQuery(),
}));

/** /api/scoring-status?providerId= (current rules and the change awaiting approval) */
export const scoringStatus = staffForward((call) => ({
  path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/status`,
  query: noQuery(),
}));

/** /api/scoring-simulate?providerId= (POST { parameters, values }) */
export const scoringSimulate = staffForward((call) => ({
  path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/simulate`,
  query: noQuery(),
}));

/** /api/scoring-decisions?providerId=&borrower=&productId=&outcome=&page=&limit= */
export const scoringDecisions = staffForward((call) => {
  const query = new URLSearchParams(call.query);
  query.delete('providerId');
  return {
    path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/decisions`,
    query,
  };
});

/** /api/settings/custom-parameters?providerId= */
export const customParameters = staffForward((call) => ({
  path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/custom-parameters`,
  query: noQuery(),
}));

/** /api/settings/data-provisioning?providerId= */
export const dataProvisioning = staffForward((call) => ({
  path: `/data-provisioning/providers/${queryId(call, 'providerId', 'Provider ID is required')}/configs`,
  query: noQuery(),
}));

/** /api/settings/data-provisioning-uploads/view?uploadId=&page=&limit= */
export const uploadView = staffForward('/data-provisioning/uploads/view');

/** /api/settings/data-fetch (GET, PUT): how customer data is fetched for scoring */
export const dataFetchSettings = staffForward('/scoring/data-fetch-settings');

/** /api/settings/statement-figures?q= (saved figures of an account or a phone) */
export const statementFigures = staffForward('/scoring/statement-figures');

/** /api/settings/statement-parameters (approved parameters and pending changes) */
export const statementParameters = staffForward('/scoring/statement-parameters');

/** /api/settings/statement-parameters/preview (fetches a statement: up to 5 minutes) */
export const statementParameterPreview = staffForward('/scoring/statement-parameters/preview', {
  timeoutMs: 330_000,
});
