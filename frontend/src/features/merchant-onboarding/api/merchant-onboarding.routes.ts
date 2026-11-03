import { staffForward } from '@/features/gebeya-core/api/forward';
import { shopperForward, storeForward } from '@/features/storefront/api/storefront.routes';

/**
 * Route handlers for merchant self-registration — re-exported by the thin
 * files under app/api. The applicant's routes live in the web shop
 * (/api/store/merchant-application: the form is public, the application needs
 * the shopper session); the staff routes need the staff session.
 */

type IdParams = { id: string };
type FileParams = { id: string; fileId: string };
const enc = (value: string) => encodeURIComponent(value);
const APPLICANT = '/storefront/merchant-application';
const STAFF = '/merchant-onboarding';

// ── The applicant (web shop, shopper session) ────────────────────────────────

/** GET /api/store/merchant-application/form */
export const applicationForm = storeForward(`${APPLICANT}/form`);

/** GET (the phone's application) and PUT (save the answers) /api/store/merchant-application */
export const myApplication = shopperForward(APPLICANT);

/** POST /api/store/merchant-application/files — one document or photo (base64 JSON). */
export const applicationFiles = shopperForward(`${APPLICANT}/files`);

/** GET (download) and DELETE /api/store/merchant-application/files/[id] */
export const applicationFile = shopperForward<IdParams>(
  ({ params }) => `${APPLICANT}/files/${enc(params.id)}`,
);

/** POST /api/store/merchant-application/submit */
export const submitApplication = shopperForward(`${APPLICANT}/submit`);

/** POST /api/store/merchant-application/withdraw */
export const withdrawApplication = shopperForward(`${APPLICANT}/withdraw`);

/** POST /api/store/merchant-application/test-sign-in — development SMS bypass only. */
export const applicantTestSignIn = shopperForward(`${APPLICANT}/test-sign-in`);

// ── Staff ─────────────────────────────────────────────────────────────────────

/** GET (in force, pending change, builder lists) and PUT (submit a change) /api/merchant-onboarding/policy */
export const policy = staffForward(`${STAFF}/policy`);

/** GET /api/merchant-onboarding/policy/versions */
export const policyVersions = staffForward(`${STAFF}/policy/versions`);

/** GET /api/merchant-onboarding/policy/versions/[id] */
export const policyVersion = staffForward<IdParams>(
  ({ params }) => `${STAFF}/policy/versions/${enc(params.id)}`,
);

/** GET /api/merchant-onboarding/applications */
export const applications = staffForward(`${STAFF}/applications`);

/** GET /api/merchant-onboarding/applications/[id] */
export const application = staffForward<IdParams>(
  ({ params }) => `${STAFF}/applications/${enc(params.id)}`,
);

/** GET /api/merchant-onboarding/applications/[id]/files/[fileId] (download) */
export const applicationFileStaff = staffForward<FileParams>(
  ({ params }) => `${STAFF}/applications/${enc(params.id)}/files/${enc(params.fileId)}`,
);

const action = (name: string) =>
  staffForward<IdParams>(({ params }) => `${STAFF}/applications/${enc(params.id)}/${name}`);

/** POST /api/merchant-onboarding/applications/[id]/request-info */
export const requestInfo = action('request-info');

/** POST /api/merchant-onboarding/applications/[id]/decline */
export const decline = action('decline');

/** POST /api/merchant-onboarding/applications/[id]/approve */
export const approve = action('approve');

/** POST /api/merchant-onboarding/applications/[id]/reevaluate */
export const reevaluate = action('reevaluate');

/** POST /api/merchant-onboarding/applications/[id]/notes */
export const notes = action('notes');

/** POST /api/merchant-onboarding/applications/[id]/test-sign-in — development SMS bypass only. */
export const testSignIn = action('test-sign-in');
