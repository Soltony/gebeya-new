import { isApiClientError } from '@/shared/errors/api-client-error';
import type { Answers, FieldIssue } from './engine';
import type { FieldDef, Localized } from './policy';
import type { ResolvedOption } from '../types';

/** Each file question's answer: the ids of the files uploaded for it (as the server counts them). */
export function fileAnswersOf(
  fields: readonly FieldDef[],
  files: ReadonlyArray<{ id: string; fieldKey: string }>,
): Answers {
  const answers: Answers = {};
  for (const field of fields) {
    if (field.type !== 'file') continue;
    const ids = files.filter((f) => f.fieldKey === field.key).map((f) => f.id);
    answers[field.key] = ids.length ? ids : null;
  }
  return answers;
}

/** The answers the server saves: files are uploaded on their own. */
export function withoutFiles(answers: Answers, fields: readonly FieldDef[]): Answers {
  const result: Answers = { ...answers };
  for (const field of fields) if (field.type === 'file') delete result[field.key];
  return result;
}

/** The values each choice question accepts. */
export function optionValuesOf(choices: Record<string, ResolvedOption[]>) {
  return Object.fromEntries(
    Object.entries(choices).map(([key, list]) => [key, list.map((o) => o.value)]),
  );
}

/** What the server said beyond its message (answers to fix, requirements not met). */
export function refusalOf(error: unknown): {
  issues?: FieldIssue[];
  wouldDecline?: boolean;
  reasons?: Localized[];
  problems?: string[];
} | null {
  if (!isApiClientError(error) || !error.details || Array.isArray(error.details)) return null;
  return error.details as {
    issues?: FieldIssue[];
    wouldDecline?: boolean;
    reasons?: Localized[];
    problems?: string[];
  };
}
