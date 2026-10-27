import { staffForward } from '@/features/gebeya-core/api/forward';

/** Route handlers for SMS management — re-exported by the thin files under app/api. */

type IdParams = { id: string };
const byId = (path: (id: string) => string) =>
  staffForward<IdParams>(({ params }) => path(encodeURIComponent(params.id)));

/** /api/sms/templates (GET, POST) */
export const templates = staffForward('/sms/templates');

/** /api/sms/templates/[id] (GET, PATCH, DELETE) */
export const template = byId((id) => `/sms/templates/${id}`);

/** /api/sms/logs (GET history, POST bulk resend) */
export const logs = staffForward('/sms/logs');

/** /api/sms/logs/[id]/resend */
export const resend = byId((id) => `/sms/logs/${id}/resend`);

/** /api/sms/campaigns (GET, POST) */
export const campaigns = staffForward('/sms/campaigns');

/** /api/sms/campaigns/preview */
export const campaignPreview = staffForward('/sms/campaigns/preview');

/** /api/sms/campaigns/[id] (GET, POST process / cancel) */
export const campaign = byId((id) => `/sms/campaigns/${id}`);

/** /api/sms/preview */
export const preview = staffForward('/sms/preview');

/** /api/sms/send */
export const send = staffForward('/sms/send');

/** /api/sms/stats */
export const stats = staffForward('/sms/stats');
