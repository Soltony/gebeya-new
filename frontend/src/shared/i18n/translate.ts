/**
 * A next-intl translator bound to a namespace, for helpers that build text outside
 * a component: the component calls useTranslations('<feature>.<area>') and passes
 * the result in, so the helper's keys live under that namespace.
 */
export type Translate = (key: string, values?: Record<string, string | number | Date>) => string;
