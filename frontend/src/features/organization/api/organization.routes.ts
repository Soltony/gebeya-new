import { staffForward, type IncomingCall } from '@/features/gebeya-core/api/forward';
import { bodyId, noQuery, queryId, uploadOf } from '@/features/gebeya-core/api/targets';

/**
 * Route handlers for districts, branches and stock locations — re-exported by
 * the thin files under app/api. The original routes took the record id from
 * the body (PUT) or `?id=` (DELETE); the backend takes it in the path.
 */

function crud(base: string) {
  return staffForward((call: IncomingCall<Record<string, string>>) => {
    if (call.method === 'PUT') return `${base}/${bodyId(call, 'id', 'ID is required')}`;
    if (call.method === 'DELETE') {
      return { path: `${base}/${queryId(call, 'id', 'ID is required')}`, query: noQuery() };
    }
    return base;
  });
}

/** /api/districts */
export const districts = crud('/districts');

/** /api/districts/branches (?districtId= filters the list) */
export const branches = crud('/districts/branches');

/** /api/branches/locations */
export const stockLocations = crud('/stock-locations');

/** /api/districts/branches/bulk — the spreadsheet upload, as base64 for the backend. */
export const branchesBulk = staffForward((call) => {
  const { fields, files } = uploadOf(call);
  const file = files.find((f) => f.field === 'file');
  return {
    path: '/districts/branches/bulk',
    body: { districtId: fields.districtId, fileName: file?.fileName, fileBase64: file?.content },
  };
});
