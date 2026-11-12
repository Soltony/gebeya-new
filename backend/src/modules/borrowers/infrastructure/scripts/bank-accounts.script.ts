import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** One account of the core banking service's answer: `{ details: [{ AccountNumber, … }] }`. */
type BankAccountDetail = { AccountNumber?: number | string | null };

/**
 * The bank accounts the core banking service registers to a phone number
 * (EXTERNAL_API_URL): the list the mini app's account selector offers. The
 * server checks a borrower's account against it instead of taking the
 * client's word that the account is theirs.
 */
export function bankAccountsScript(deps: ScriptDeps) {
  const { env, fetch } = deps;

  /** The service's answer, status and body as they came. */
  async function fetchBankAccounts(phoneNumber: string): Promise<{ status: number; data: any }> {
    const auth =
      'Basic ' +
      Buffer.from(`${env.EXTERNAL_API_USERNAME}:${env.EXTERNAL_API_PASSWORD}`).toString('base64');
    const res = await fetch(env.EXTERNAL_API_URL ?? '', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body: JSON.stringify({ phoneNumber }),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  /** Account numbers the bank registers to the phone; null when the bank could not be asked. */
  async function bankAccountNumbers(phoneNumber: string): Promise<Set<string> | null> {
    try {
      const { status, data } = await fetchBankAccounts(phoneNumber);
      if (status < 200 || status >= 300 || !Array.isArray(data?.details)) return null;
      return new Set(
        (data.details as BankAccountDetail[])
          .map((d) => String(d?.AccountNumber ?? '').trim())
          .filter(Boolean),
      );
    } catch {
      return null;
    }
  }

  return { fetchBankAccounts, bankAccountNumbers };
}

export type BankAccountsScript = ReturnType<typeof bankAccountsScript>;
