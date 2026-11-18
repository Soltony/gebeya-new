'use client';

import { useOnboardingVocab } from './use-vocab';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileQuestion, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/shadcn/dropdown-menu';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import { keyFromLabel, uniqueKey, usesOf } from '../../lib/builder-choices';
import {
  CORE_FIELDS,
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  NO_TEXT,
  blankField,
  isCoreField,
  text,
  type FieldDef,
  type FieldType,
  type RegistrationPolicy,
  type Section,
  inLocale,
} from '../../lib/policy';
import type { BuilderOptions } from '../../types';
import { QuestionSheet } from './question-sheet';
import { LocalizedInput, Pill } from './shared';

/** The application form: sections in order, each with its questions. */
export function FormEditor({
  policy,
  publishedKeys,
  options,
  readOnly,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  /** Keys of the version in force: they cannot change. */
  publishedKeys: ReadonlySet<string>;
  options: BuilderOptions;
  readOnly: boolean;
  onChange: (policy: RegistrationPolicy) => void;
}>) {
  const locale = useLocale();
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.formEditor');
  const { toast } = useToast();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [sectionDialog, setSectionDialog] = useState<{
    index: number | null;
    section: Section;
  } | null>(null);
  const editing = editingKey ? (policy.fields.find((f) => f.key === editingKey) ?? null) : null;

  const setFields = (fields: FieldDef[]) => onChange({ ...policy, fields });

  const addQuestion = (type: FieldType, section: string) => {
    const key = uniqueKey(
      keyFromLabel(FIELD_TYPE_LABELS[type]),
      new Set(policy.fields.map((f) => f.key)),
    );
    setFields([...policy.fields, blankField(key, type, section)]);
    setEditingKey(key);
  };

  /** Moves a question past its neighbour in the same section. */
  const move = (field: FieldDef, by: -1 | 1) => {
    const same = policy.fields.filter((f) => f.section === field.section);
    const neighbour = same[same.indexOf(field) + by];
    if (!neighbour) return;
    const fields = [...policy.fields];
    const a = fields.indexOf(field);
    const b = fields.indexOf(neighbour);
    [fields[a], fields[b]] = [fields[b]!, fields[a]!];
    setFields(fields);
  };

  const remove = (field: FieldDef) => {
    const uses = usesOf(policy, field.key);
    if (uses.length) {
      toast({
        title: t('thisQuestionIsIn'),
        description: t('changeFirst', { uses: uses.join(', ') }),
        variant: 'destructive',
      });
      return;
    }
    setFields(policy.fields.filter((f) => f !== field));
  };

  const moveSection = (index: number, by: -1 | 1) => {
    const sections = [...policy.sections];
    const [item] = sections.splice(index, 1);
    sections.splice(index + by, 0, item!);
    onChange({ ...policy, sections });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-1 p-4 text-sm text-muted-foreground">
          <p>
            {t('applicantsAnswerOneSection')}{' '}
            <Pill variant="secondary" className="px-1.5 py-0 text-[10px]">
              {t('builtIn')}
            </Pill>
            {t('becomeTheMerchantAnd')}
          </p>
          <p>{t('aQuestionCanBe')}</p>
        </CardContent>
      </Card>

      {policy.sections.map((section, sectionIndex) => {
        const fields = policy.fields.filter((f) => f.section === section.id);
        return (
          <Card key={section.id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="min-w-0">
                <CardTitle className="text-base">
                  <span className="mr-2 text-muted-foreground">
                    {t('step', { value: sectionIndex + 1 })}
                  </span>
                  {inLocale(section.title, locale)}
                </CardTitle>
                {section.description.en ? (
                  <CardDescription>{inLocale(section.description, locale)}</CardDescription>
                ) : null}
              </div>
              {readOnly ? null : (
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={sectionIndex === 0}
                    onClick={() => moveSection(sectionIndex, -1)}
                    aria-label={t('moveSectionUp')}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={sectionIndex === policy.sections.length - 1}
                    onClick={() => moveSection(sectionIndex, 1)}
                    aria-label={t('moveSectionDown')}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('editSection')}
                    onClick={() => setSectionDialog({ index: sectionIndex, section })}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('removeSection')}
                    className="hover:text-destructive"
                    disabled={fields.length > 0 || policy.sections.length === 1}
                    title={fields.length ? t('moveOrRemoveIts') : undefined}
                    onClick={() =>
                      onChange({
                        ...policy,
                        sections: policy.sections.filter((s) => s !== section),
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              {fields.length === 0 ? (
                <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                  {t('noQuestionsInThis')}
                </p>
              ) : null}
              {fields.map((field, index) => (
                <QuestionRow
                  key={field.key}
                  field={field}
                  first={index === 0}
                  last={index === fields.length - 1}
                  readOnly={readOnly}
                  onEdit={() => setEditingKey(field.key)}
                  onMove={(by) => move(field, by)}
                  onToggle={() =>
                    setFields(
                      policy.fields.map((f) => (f === field ? { ...f, enabled: !f.enabled } : f)),
                    )
                  }
                  onRemove={() => remove(field)}
                />
              ))}
              {readOnly ? null : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="mt-2">
                      <Plus className="mr-1 h-4 w-4" /> {t('addAQuestion')}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
                    {FIELD_TYPES.map((type) => (
                      <DropdownMenuItem key={type} onSelect={() => addQuestion(type, section.id)}>
                        {vocab.fieldType(type)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </CardContent>
          </Card>
        );
      })}

      {readOnly ? null : (
        <Button
          variant="outline"
          onClick={() =>
            setSectionDialog({
              index: null,
              section: {
                id: uniqueKey('section', new Set(policy.sections.map((s) => s.id))),
                title: text('New section'),
                description: NO_TEXT,
              },
            })
          }
        >
          <Plus className="mr-1 h-4 w-4" /> {t('addASection')}
        </Button>
      )}

      <QuestionSheet
        policy={policy}
        field={editing}
        keyEditable={!!editing && !publishedKeys.has(editing.key)}
        options={options}
        readOnly={readOnly}
        onClose={() => setEditingKey(null)}
        onChange={(next, previousKey) => {
          setFields(policy.fields.map((f) => (f.key === previousKey ? next : f)));
          if (next.key !== previousKey) setEditingKey(next.key);
        }}
      />

      <Dialog
        open={!!sectionDialog}
        onOpenChange={(open) => (open ? undefined : setSectionDialog(null))}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {sectionDialog?.index == null ? t('newSection') : t('section')}
            </DialogTitle>
          </DialogHeader>
          {sectionDialog ? (
            <div className="space-y-4">
              <LocalizedInput
                label={t('title')}
                required
                value={sectionDialog.section.title}
                onChange={(title) =>
                  setSectionDialog({
                    ...sectionDialog,
                    section: { ...sectionDialog.section, title },
                  })
                }
              />
              <LocalizedInput
                label={t('description')}
                multiline
                rows={2}
                value={sectionDialog.section.description}
                onChange={(description) =>
                  setSectionDialog({
                    ...sectionDialog,
                    section: { ...sectionDialog.section, description },
                  })
                }
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSectionDialog(null)}>
              {t('cancel')}
            </Button>
            <Button
              disabled={!sectionDialog?.section.title.en.trim()}
              onClick={() => {
                if (!sectionDialog) return;
                const sections =
                  sectionDialog.index == null
                    ? [...policy.sections, sectionDialog.section]
                    : policy.sections.map((s, i) =>
                        i === sectionDialog.index ? sectionDialog.section : s,
                      );
                onChange({ ...policy, sections });
                setSectionDialog(null);
              }}
            >
              {t('done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QuestionRow({
  field,
  first,
  last,
  readOnly,
  onEdit,
  onMove,
  onToggle,
  onRemove,
}: Readonly<{
  field: FieldDef;
  first: boolean;
  last: boolean;
  readOnly: boolean;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onToggle: () => void;
  onRemove: () => void;
}>) {
  const locale = useLocale();
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.formEditor');
  const core = isCoreField(field.key) ? CORE_FIELDS[field.key] : null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-md border p-3',
        !field.enabled && 'bg-muted/40 opacity-70',
      )}
    >
      <FileQuestion className="h-4 w-4 shrink-0 text-muted-foreground" />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onEdit}>
        <span className="block truncate text-sm font-medium">
          {inLocale(field.label, locale) || field.key}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{vocab.fieldType(field.type)}</span>
          <span className="font-mono">· {field.key}</span>
          {core ? (
            <Pill variant="secondary" className="px-1.5 py-0 text-[10px]">
              {t('builtIn')}
            </Pill>
          ) : null}
          {field.required ? (
            <Pill variant="outline" className="px-1.5 py-0 text-[10px]">
              {t('required')}
            </Pill>
          ) : null}
          {field.visibleWhen ? (
            <Pill variant="outline" className="border-sky-300 px-1.5 py-0 text-[10px] text-sky-800">
              {t('conditional')}
            </Pill>
          ) : null}
          {field.requiredWhen ? (
            <Pill variant="outline" className="px-1.5 py-0 text-[10px]">
              {t('sometimesRequired')}
            </Pill>
          ) : null}
          {!field.label.am ? (
            <Pill
              variant="outline"
              className="border-amber-300 px-1.5 py-0 text-[10px] text-amber-800"
            >
              {t('noAmharic')}
            </Pill>
          ) : null}
          {!field.enabled ? (
            <Pill variant="outline" className="px-1.5 py-0 text-[10px]">
              {t('notAsked')}
            </Pill>
          ) : null}
        </span>
      </button>
      <div className="flex">
        <Button size="icon" variant="ghost" onClick={onEdit} aria-label={t('editQuestion')}>
          <Pencil className="h-4 w-4" />
        </Button>
        {readOnly ? null : (
          <>
            <Button
              size="icon"
              variant="ghost"
              disabled={first}
              onClick={() => onMove(-1)}
              aria-label={t('moveUp')}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={last}
              onClick={() => onMove(1)}
              aria-label={t('moveDown')}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={!!core?.alwaysRequired}
              onClick={onToggle}
              aria-label={field.enabled ? t('stopAsking') : t('askAgain')}
              title={field.enabled ? t('stopAsking') : t('askAgain')}
            >
              {field.enabled ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              disabled={!!core}
              className="hover:text-destructive"
              onClick={onRemove}
              aria-label={t('removeQuestion')}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
