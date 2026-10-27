import { bffFetch } from '@/infrastructure/api/bff-fetch';

/**
 * gebeya/src/actions/npl.ts#updateNplStatus, which the NPL screen called as a
 * server action: now a BFF call (the backend runs the same NPL job).
 */
export async function updateNplStatus(): Promise<{
  success: boolean;
  message: string;
  updatedCount: number;
}> {
  const res = await bffFetch('/api/npl/status-update', { method: 'POST' });
  const data = (await res.json()) as {
    success?: boolean;
    message?: string;
    updatedCount?: number;
    error?: string;
  };
  if (!res.ok) {
    return {
      success: false,
      message: data.error || 'Failed to update NPL status.',
      updatedCount: 0,
    };
  }
  return {
    success: data.success ?? false,
    message: data.message ?? '',
    updatedCount: data.updatedCount ?? 0,
  };
}
