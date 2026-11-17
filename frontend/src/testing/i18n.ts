import { createTranslator } from 'next-intl';
import { loadMessages } from '@/infrastructure/i18n/messages';
import type { Translate } from '@/shared/i18n/translate';

/**
 * Unit tests of helpers that take a translator: the English messages under a
 * namespace, the way a component's useTranslations(namespace) would give them.
 *
 *   const t = translator('marketplace.discounts');
 *   expect(describeSchedule(rule, t)).toBe('No end date');
 */
const messages = await loadMessages('en');

export function translator(namespace: string): Translate {
  return createTranslator({ locale: 'en', messages, namespace }) as unknown as Translate;
}
