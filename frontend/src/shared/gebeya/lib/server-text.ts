/**
 * Fixed sentences the server sends or stores in English (reasons, notes, why a
 * payment failed), and the message each has under gebeya.serverText.
 */
const SERVER_TEXT: Record<string, string> = {
  'Borrower exited NPL (loan fully repaid).': 'nplExitedRepaid',
  'NPL loan fully repaid via CBS auto-debit.': 'nplRepaidAutoDebit',
  'Manual cleanup from NPL Collection page.': 'nplManualCleanup',
  // YagoutPay payments (backend yagout-session.ts and payment-summary.ts).
  "The payment didn't go through. If money left your account, don't pay again: we'll confirm it.":
    'yagoutFailed',
  "The payment wasn't finished in time. If money left your account, don't pay again: we'll confirm it.":
    'yagoutExpired',
  'The payment was cancelled.': 'yagoutCancelled',
  "We didn't get a result for your YagoutPay payment. If money left your account, don't pay again — we'll confirm it. Otherwise you can try again.":
    'yagoutNoResult',
};

/** The message key of a sentence we know; undefined for any other, which is shown as it came. */
export function serverTextKey(text: string): string | undefined {
  return SERVER_TEXT[text.trim()];
}
