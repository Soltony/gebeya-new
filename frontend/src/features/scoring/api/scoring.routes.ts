import { staffForward } from '@/features/gebeya-core/api/forward';
import { bodyId, noQuery, queryId, uploadOf } from '@/features/gebeya-core/api/targets';

/**
 * Route handlers for the scoring engine and data provisioning — re-exported by
 * the thin files under app/api (original paths; ids move from query / body
 * into the backend path).
 */

/** /api/scoring-history (GET ?providerId=, DELETE ?id=) */
export const scoringHistory = staffForward((call) =>
  call.method === 'DELETE'
    ? { path: `/scoring/history/${queryId(call, 'id', 'ID is required')}`, query: noQuery() }
    : {
        path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/history`,
        query: noQuery(),
      },
);

/** /api/settings/custom-parameters?providerId= */
export const customParameters = staffForward((call) => ({
  path: `/scoring/providers/${queryId(call, 'providerId', 'Provider ID is required')}/custom-parameters`,
  query: noQuery(),
}));

/** /api/settings/data-provisioning (GET ?providerId=, POST, PUT { id }, DELETE ?id=) */
export const dataProvisioning = staffForward((call) => {
  switch (call.method) {
    case 'POST':
      return '/data-provisioning/configs';
    case 'PUT':
      return `/data-provisioning/configs/${bodyId(call, 'id', 'ID is required')}`;
    case 'DELETE':
      return {
        path: `/data-provisioning/configs/${queryId(call, 'id', 'ID is required')}`,
        query: noQuery(),
      };
    default:
      return {
        path: `/data-provisioning/providers/${queryId(call, 'providerId', 'Provider ID is required')}/configs`,
        query: noQuery(),
      };
  }
});

/**
 * /api/settings/data-provisioning-uploads (POST multipart: file, configId,
 * productFilter, productId — sent as base64; DELETE ?uploadId=)
 */
export const dataProvisioningUploads = staffForward((call) => {
  if (call.method === 'DELETE') {
    return {
      path: `/data-provisioning/uploads/${queryId(call, 'uploadId', 'Upload ID is required')}`,
      query: noQuery(),
    };
  }
  const { fields, files } = uploadOf(call);
  const file = files.find((f) => f.field === 'file');
  return {
    path: '/data-provisioning/uploads',
    body: {
      configId: fields.configId || undefined,
      productFilter: fields.productFilter === 'true',
      productId: fields.productId || undefined,
      fileName: file?.fileName,
      mimeType: file?.mimeType,
      fileBase64: file?.content,
    },
  };
});

/** /api/settings/data-provisioning-uploads/view?uploadId=&page=&limit= */
export const uploadView = staffForward('/data-provisioning/uploads/view');
