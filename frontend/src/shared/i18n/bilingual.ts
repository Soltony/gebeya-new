/**
 * Text a merchant enters in English and, optionally, in Amharic (an item's
 * name and description): the one in the reader's language when it was
 * entered, the other one otherwise. Null when neither was.
 */
export function bilingual(
  english: string | null | undefined,
  amharic: string | null | undefined,
  locale: string,
): string | null {
  const [first, second] = locale === 'am' ? [amharic, english] : [english, amharic];
  if (first?.trim()) return first;
  if (second?.trim()) return second;
  return null;
}

export type BilingualItem = {
  name: string;
  nameAm?: string | null;
  description?: string | null;
  descriptionAm?: string | null;
};

/** The item's name in the reader's language (the English name is always entered). */
export function itemName(item: BilingualItem, locale: string): string {
  return bilingual(item.name, item.nameAm, locale) ?? item.name;
}

/**
 * The item with `name` (and `description`, when it has one) in the reader's
 * language, so screens can keep reading `item.name` and `item.description`.
 */
export function localizeItem<T extends BilingualItem>(item: T, locale: string): T {
  const localized = { ...item, name: itemName(item, locale) };
  if ('description' in item || 'descriptionAm' in item) {
    localized.description = bilingual(item.description, item.descriptionAm, locale);
  }
  return localized;
}
