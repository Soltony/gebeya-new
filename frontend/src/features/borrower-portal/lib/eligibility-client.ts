import { bffFetch } from '@/infrastructure/api/bff-fetch';

export interface EligibilityResult {
  isEligible: boolean;
  reason: string;
  score: number;
  maxLoanAmount: number;
}

/**
 * gebeya/src/actions/eligibility.ts#checkLoanEligibility, which the dashboard
 * called as a server action: now a BFF call. The backend checks the borrower
 * of the session (the `borrowerId` argument stays for the callers' sake).
 */
export async function checkLoanEligibility(
  _borrowerId: string,
  providerId: string,
  productId: string,
): Promise<EligibilityResult> {
  const res = await bffFetch('/api/eligibility/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId, productId }),
  });
  const data = (await res.json()) as EligibilityResult & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to check eligibility.');
  return data;
}
