'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/shared/gebeya/lib/utils';
import type { PolicyChange } from '../../lib/policy-diff';
import { Pill } from './shared';

const KIND_STYLES: Record<PolicyChange['kind'], string> = {
  added: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  removed: 'border-red-300 bg-red-50 text-red-800',
  changed: 'border-sky-300 bg-sky-50 text-sky-800',
};

/** The differences between two versions of the form and criteria, grouped by area. */
export function PolicyDiffList({ changes }: Readonly<{ changes: PolicyChange[] }>) {
  const t = useTranslations('merchantOnboarding.policyDiffList');
  const tDiff = useTranslations('merchantOnboarding.policyDiff');
  if (changes.length === 0)
    return <p className="text-sm text-muted-foreground">{t('noDifferences')}</p>;
  const areas = [...new Set(changes.map((c) => c.area))];
  return (
    <div className="space-y-4">
      {areas.map((area) => (
        <section key={area}>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tDiff(`area.${area}`)}
          </h4>
          <ul className="space-y-2">
            {changes
              .filter((c) => c.area === area)
              .map((change, i) => (
                <li key={i} className="rounded-md border p-2.5 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <Pill variant="outline" className={cn('capitalize', KIND_STYLES[change.kind])}>
                      {tDiff(`kind.${change.kind}`)}
                    </Pill>
                    <span className="font-medium">{change.name}</span>
                  </span>
                  {change.details.length ? (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted-foreground">
                      {change.details.map((detail, j) => (
                        <li key={j} className="break-words">
                          {detail}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
