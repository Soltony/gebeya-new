'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 as Loader } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import type { ScoringParameter } from '@/shared/gebeya/lib/types';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { describeRule, type ScoringField } from './scoring-fields';

/** How one parameter contributed to a score (backend loans/domain/scoring-rules.ts). */
export interface ParameterScore {
  parameter: string;
  weight: number;
  value: unknown;
  points: number;
  rule: { condition: string; value: string; score: number } | null;
}

interface SimulationResult {
  score: number;
  maxScore: number;
  breakdown: ParameterScore[];
}

const inputType = (field: ScoringField | undefined) =>
  field?.type === 'date' ? 'date' : field?.type === 'number' ? 'number' : 'text';

/** Each parameter's value, the rule that counted and its points. */
export function ScoreBreakdownTable({ breakdown }: { breakdown: ParameterScore[] }) {
  const t = useTranslations('scoring');
  return (
    <div className="border rounded-md">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('simulator.parameter')}</TableHead>
            <TableHead>{t('simulator.value')}</TableHead>
            <TableHead>{t('simulator.rule')}</TableHead>
            <TableHead className="text-right">{t('simulator.points')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {breakdown.map((row, i) => (
            <TableRow key={`${row.parameter}-${i}`}>
              <TableCell className="font-medium">{row.parameter || '—'}</TableCell>
              <TableCell>
                {row.value === null || row.value === undefined ? (
                  <span className="text-muted-foreground">{t('simulator.noValue')}</span>
                ) : (
                  String(row.value)
                )}
              </TableCell>
              <TableCell>
                {row.rule ? (
                  describeRule(t, row.rule.condition, row.rule.value)
                ) : (
                  <span className="text-muted-foreground">{t('simulator.noRule')}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.points} / {row.weight}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Scores sample values with the rules being edited, through the backend evaluator loan
 * eligibility uses, and shows how each parameter contributed.
 */
export function ScoreSimulator({
  providerId,
  parameters,
  availableFields,
  providerColor = '#fdb913',
}: {
  providerId: string;
  parameters: ScoringParameter[];
  availableFields: ScoringField[];
  providerColor?: string;
}) {
  const t = useTranslations('scoring');
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fieldsInUse = useMemo(() => {
    const names = Array.from(new Set(parameters.map((p) => p.name).filter(Boolean)));
    return names.map(
      (name) =>
        availableFields.find((f) => f.value === name) ?? {
          value: name,
          label: name,
          type: 'number',
          options: [],
        },
    );
  }, [parameters, availableFields]);

  // A result no longer matches once the rules or the values change.
  useEffect(() => {
    setResult(null);
    setError(null);
  }, [parameters, values]);

  const calculate = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await bffFetch(`/api/scoring-simulate?providerId=${providerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parameters, values }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || t('simulator.error'));
      setResult(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('simulator.title')}</CardTitle>
        <CardDescription>{t('simulator.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {fieldsInUse.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {fieldsInUse.map((field) => (
              <div key={field.value} className="space-y-2">
                <Label htmlFor={`preview-${field.value}`}>{field.label}</Label>
                {field.type === 'select' ? (
                  <Select
                    onValueChange={(value) =>
                      setValues((prev) => ({ ...prev, [field.value]: value }))
                    }
                    value={values[field.value] || ''}
                  >
                    <SelectTrigger id={`preview-${field.value}`}>
                      <SelectValue placeholder={t('simulator.select', { field: field.label })} />
                    </SelectTrigger>
                    <SelectContent>
                      {(field.options as string[]).filter(Boolean).map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`preview-${field.value}`}
                    type={inputType(field)}
                    value={values[field.value] || ''}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [field.value]: e.target.value }))
                    }
                    placeholder={t('simulator.enter', { field: field.label })}
                  />
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-4">
            {t('simulator.noParameters')}
          </p>
        )}
        <div className="flex items-center justify-between">
          <Button
            onClick={calculate}
            style={{ backgroundColor: providerColor }}
            className="text-white"
            disabled={fieldsInUse.length === 0 || loading}
          >
            {loading && <Loader className="mr-2 h-4 w-4 animate-spin" />}
            {t('simulator.calculate')}
          </Button>
          {result && (
            <div className="text-right">
              <p className="text-sm text-muted-foreground">{t('simulator.calculated')}</p>
              <p className="text-3xl font-bold">
                {result.score}
                <span className="text-base font-normal text-muted-foreground">
                  {' '}
                  {t('simulator.ofPossible', { max: result.maxScore })}
                </span>
              </p>
            </div>
          )}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {result && <ScoreBreakdownTable breakdown={result.breakdown} />}
      </CardContent>
    </Card>
  );
}
