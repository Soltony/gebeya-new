/**
 * Outbound SMS. Implemented by the SMS module's gateway adapter (the bank's
 * SMS service); any feature may inject it.
 *
 *   await sms.send('0911223344', 'Your order is on the way');
 *
 * Never throws: a failed delivery is reported in the result so callers decide
 * whether it matters (most notifications are best effort).
 */
export interface SmsSendResult {
  ok: boolean;
  status?: number;
  body?: string | null;
  error?: string;
  /** Development SMS bypass (ALLOW_SMS_BYPASS): logged, not sent. */
  bypassed?: boolean;
}

export interface SmsSender {
  send(to: string, text: string, logMetadata?: Record<string, unknown>): Promise<SmsSendResult>;
}

export const SMS_SENDER = Symbol('SmsSender');
