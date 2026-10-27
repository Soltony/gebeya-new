/**
 * The global kill switch for disbursements (DisbursementControl, id 'global').
 * Read before any money leaves; fails OPEN (enabled) when the flag cannot be
 * read, exactly as the original application did.
 */
export interface DisbursementSwitch {
  get(): Promise<{ enabled: boolean; updatedAt: Date | null }>;
  isEnabled(): Promise<boolean>;
  set(enabled: boolean, updatedById: string): Promise<{ enabled: boolean; updatedAt: Date | null }>;
}

export const DISBURSEMENT_SWITCH = Symbol('DisbursementSwitch');
