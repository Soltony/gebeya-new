'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo } from 'react';
import { formatDate, formatRelative, humanizeCode } from '@/shared/lib/format';

/**
 * Words for values the server sends as codes or fixed English (statuses,
 * change types, entity names, system roles, permission descriptions, dates),
 * in the reader's language. Unknown values show as they are, so a new code
 * never breaks a screen; it only waits for its translation.
 */

type DateInput = string | Date | null | undefined;

const codeKey = (code: string) =>
  code
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

/** "LoanProduct" → "Loan product". */
const humanizeEntity = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

/** Status, source and change-type codes ("ACTIVE", "Active", "UPDATE"): gebeya.codes. */
export function useCodeLabel() {
  const t = useTranslations('gebeya.codes');
  return useCallback(
    (code: string | null | undefined): string => {
      if (!code) return '—';
      const key = codeKey(code);
      return t.has(key) ? t(key) : code;
    },
    [t],
  );
}

/** What a change request is about ("LoanProduct", "MerchantItem"): gebeya.entities. */
export function useEntityLabel() {
  const t = useTranslations('gebeya.entities');
  return useCallback(
    (entityType: string | null | undefined): string => {
      if (!entityType) return '—';
      return t.has(entityType) ? t(entityType) : humanizeEntity(entityType);
    },
    [t],
  );
}

/** A role code ("SUPER_ADMIN"): the product's own roles translated, others humanized. */
export function useRoleLabel() {
  const t = useTranslations('gebeya.roles');
  return useCallback(
    (code: string): string => (t.has(codeKey(code)) ? t(codeKey(code)) : humanizeCode(code)),
    [t],
  );
}

/** The product's own roles ("SUPER_ADMIN") in the reader's language; null for roles staff named. */
export function useSystemRoleName() {
  const t = useTranslations('gebeya.roles');
  return useCallback(
    (code: string | null | undefined): string | null =>
      code && t.has(codeKey(code)) ? t(codeKey(code)) : null,
    [t],
  );
}

/**
 * A permission's description ("merchant-dashboard:create" → "Merchant dashboard —
 * Create"), or `fallback` (the server's words) for codes without one.
 */
export function usePermissionLabel() {
  const t = useTranslations('gebeya.permissions');
  return useCallback(
    (code: string, fallback?: string | null): string => {
      const framework = `framework.${code.replace(/[:*]/g, (c) => (c === ':' ? '_' : 'all'))}`;
      if (t.has(framework)) return t(framework);
      const [resource = '', action = ''] = code.split(':');
      if (t.has(`modules.${resource}`) && t.has(`actions.${action}`))
        return t('moduleAction', {
          module: t(`modules.${resource}`),
          action: t(`actions.${action}`),
        });
      return fallback ?? code;
    },
    [t],
  );
}

/** A module's name ("merchant-dashboard" → "Merchant dashboard"), humanized when unknown. */
export function useModuleLabel() {
  const t = useTranslations('gebeya.permissions.modules');
  return useCallback(
    (module: string): string => (t.has(module) ? t(module) : humanizeCode(module)),
    [t],
  );
}

/**
 * Fixed sentences the server stores in English (reasons, notes): translated
 * when known (gebeya.serverText), shown as they are otherwise.
 */
const SERVER_TEXT: Record<string, string> = {
  'Borrower exited NPL (loan fully repaid).': 'nplExitedRepaid',
  'NPL loan fully repaid via CBS auto-debit.': 'nplRepaidAutoDebit',
  'Manual cleanup from NPL Collection page.': 'nplManualCleanup',
};

export function useServerText() {
  const t = useTranslations('gebeya.serverText');
  return useCallback(
    (text: string | null | undefined): string => {
      if (!text) return '';
      const key = SERVER_TEXT[text.trim()];
      return key ? t(key) : text;
    },
    [t],
  );
}

/** Dates in the reader's language (Intl), instead of date-fns patterns with English month names. */
export function useDates() {
  const locale = useLocale();
  return useMemo(
    () => ({
      locale,
      /** "Nov 18, 2026" */
      date: (value: DateInput) => formatDate(value, locale),
      /** "November 18, 2026" */
      longDate: (value: DateInput) => formatDate(value, locale, { dateStyle: 'long' }),
      /** "Nov 18, 2026, 2:05 PM" */
      dateTime: (value: DateInput) =>
        formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' }),
      /** "November 18, 2026 at 2:05:31 PM" */
      longDateTime: (value: DateInput) =>
        formatDate(value, locale, { dateStyle: 'long', timeStyle: 'medium' }),
      /** "Nov 18" */
      dayMonth: (value: DateInput) => formatDate(value, locale, { month: 'short', day: 'numeric' }),
      /** "Nov 18, 2:05 PM" */
      dayMonthTime: (value: DateInput) =>
        formatDate(value, locale, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
      /** "5 minutes ago" */
      relative: (value: DateInput) => formatRelative(value, locale),
    }),
    [locale],
  );
}
