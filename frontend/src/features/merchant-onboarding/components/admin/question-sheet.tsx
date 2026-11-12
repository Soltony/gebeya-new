'use client';

import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Separator } from '@/shared/shadcn/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import { Switch } from '@/shared/shadcn/switch';
import { Textarea } from '@/shared/shadcn/textarea';
import { builderChoices, questionsAbove } from '../../lib/builder-choices';
import {
  CORE_FIELDS,
  DATE_LIMITS,
  DATE_LIMIT_LABELS,
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  FILE_KINDS,
  FILE_KIND_LABELS,
  MAX_FILE_MB,
  MAX_FILES_PER_FIELD,
  OPTION_SOURCES,
  OPTION_SOURCE_LABELS,
  VALUE_KIND_OF,
  isCoreField,
  text,
  type FieldDef,
  type FieldType,
  type Option,
  type OptionSource,
  type RegistrationPolicy,
} from '../../lib/policy';
import type { BuilderOptions } from '../../types';
import { ConditionEditor } from './condition-editor';
import { LocalizedInput, NumberField, Setting } from './shared';

const TEXT_TYPES: FieldType[] = ['text', 'textarea', 'phone', 'email', 'url'];

/** Everything about one question: its words, when it is asked and required, and its type's limits. */
export function QuestionSheet({
  policy,
  field,
  keyEditable,
  options,
  readOnly,
  onChange,
  onClose,
}: Readonly<{
  policy: RegistrationPolicy;
  field: FieldDef | null;
  /** Keys are fixed once published: answers are stored under them. */
  keyEditable: boolean;
  options: BuilderOptions;
  readOnly: boolean;
  onChange: (field: FieldDef, previousKey: string) => void;
  onClose: () => void;
}>) {
  return (
    <Sheet open={!!field} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        {field ? (
          <QuestionSettings
            policy={policy}
            field={field}
            keyEditable={keyEditable}
            options={options}
            readOnly={readOnly}
            onChange={(next) => onChange(next, field.key)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function QuestionSettings({
  policy,
  field,
  keyEditable,
  options,
  readOnly,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  field: FieldDef;
  keyEditable: boolean;
  options: BuilderOptions;
  readOnly: boolean;
  onChange: (field: FieldDef) => void;
}>) {
  const core = isCoreField(field.key) ? CORE_FIELDS[field.key] : null;
  const fixed = !!core?.alwaysRequired;
  const set = <K extends keyof FieldDef>(key: K, value: FieldDef[K]) =>
    onChange({ ...field, [key]: value });
  const above = questionsAbove(policy, field.key);
  const context = { fields: above, allowFacts: false, choices: builderChoices(policy, options) };
  const kind = VALUE_KIND_OF[field.type];

  return (
    <fieldset disabled={readOnly} className="space-y-6 pb-10">
      <SheetHeader>
        <SheetTitle>{field.label.en || 'Question'}</SheetTitle>
        <SheetDescription>
          {core
            ? `Built-in question: it becomes ${core.becomes}. Its key and type are fixed.`
            : 'A question of your own: its answer is kept with the application and can be used in the criteria.'}
        </SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Setting label="Type">
          <Select
            value={field.type}
            disabled={!!core}
            onValueChange={(type) => onChange(retype(field, type as FieldType))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FIELD_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {FIELD_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
        <Setting
          label="Key"
          hint={
            keyEditable
              ? 'Letters and digits, starting with a small letter. Fixed once published.'
              : 'Fixed: answers are stored under it.'
          }
        >
          <div className="relative">
            <Input
              value={field.key}
              disabled={!keyEditable || !!core}
              className="font-mono"
              onChange={(e) => set('key', e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 40))}
            />
            {!keyEditable || core ? (
              <Lock className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            ) : null}
          </div>
        </Setting>
        <Setting label="Section">
          <Select value={field.section} onValueChange={(section) => set('section', section)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {policy.sections.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.title.en}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
      </div>

      <LocalizedInput
        label={field.type === 'checkbox' ? 'Statement the applicant ticks' : 'Question'}
        required
        value={field.label}
        onChange={(label) => set('label', label)}
        multiline={field.type === 'checkbox'}
      />
      <LocalizedInput
        label="Help text"
        value={field.help}
        onChange={(help) => set('help', help)}
        multiline
        rows={2}
        hint="Shown under the question."
      />
      {TEXT_TYPES.includes(field.type) || kind === 'number' ? (
        <LocalizedInput
          label="Placeholder"
          value={field.placeholder}
          onChange={(placeholder) => set('placeholder', placeholder)}
        />
      ) : null}

      <Separator />

      <div className="grid gap-4 sm:grid-cols-2">
        <SwitchSetting
          label="Asked"
          hint={fixed ? 'Always asked.' : 'Off: not asked; criteria see it as not answered.'}
          checked={field.enabled}
          disabled={fixed}
          onChange={(enabled) => set('enabled', enabled)}
        />
        <SwitchSetting
          label={field.type === 'checkbox' ? 'Must be ticked' : 'Required'}
          hint={fixed ? 'Always required.' : 'Applicants cannot submit without it.'}
          checked={field.required}
          disabled={fixed}
          onChange={(required) => set('required', required)}
        />
        {field.type === 'checkbox' ? (
          <SwitchSetting
            label="Link to the merchant terms"
            hint="Shows “Read the merchant terms” beside the statement. Write the terms under Decisions & approval › Merchant terms."
            checked={field.showTerms}
            onChange={(showTerms) => set('showTerms', showTerms)}
          />
        ) : null}
      </div>

      {!fixed ? (
        <>
          <Setting
            label="Show when"
            hint="Asked only when this holds. Tests the questions above this one."
          >
            <ConditionEditor
              value={field.visibleWhen}
              onChange={(visibleWhen) => set('visibleWhen', visibleWhen)}
              context={context}
              allowEmpty
              emptyLabel="Always asked"
            />
          </Setting>
          {!field.required ? (
            <Setting label="Required when" hint="Required only when this holds.">
              <ConditionEditor
                value={field.requiredWhen}
                onChange={(requiredWhen) => set('requiredWhen', requiredWhen)}
                context={context}
                allowEmpty
                emptyLabel="Never required"
              />
            </Setting>
          ) : null}
        </>
      ) : null}

      <Separator />

      <TypeSettings field={field} options={options} onChange={onChange} />

      <Setting
        label="Note for reviewers"
        hint="Never shown to applicants: what to check, where to verify it."
      >
        <Textarea
          rows={2}
          value={field.internalNote}
          onChange={(e) => set('internalNote', e.target.value)}
        />
      </Setting>
    </fieldset>
  );
}

/** A question changed to another type keeps its words and drops limits that no longer apply. */
function retype(field: FieldDef, type: FieldType): FieldDef {
  const kind = VALUE_KIND_OF[type];
  return {
    ...field,
    type,
    options:
      kind === 'choice' || kind === 'choices'
        ? (field.options ?? {
            kind: 'static',
            options: [{ value: 'option1', label: text('Option 1') }],
          })
        : null,
    pattern: kind === 'text' ? field.pattern : null,
    minLength: kind === 'text' ? field.minLength : null,
    maxLength: kind === 'text' ? field.maxLength : null,
    min: kind === 'number' ? field.min : null,
    max: kind === 'number' ? field.max : null,
    minSelected: kind === 'choices' ? field.minSelected : null,
    maxSelected: kind === 'choices' ? field.maxSelected : null,
  };
}

function SwitchSetting({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: Readonly<{
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-md border p-3">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

function TypeSettings({
  field,
  options,
  onChange,
}: Readonly<{ field: FieldDef; options: BuilderOptions; onChange: (field: FieldDef) => void }>) {
  const set = <K extends keyof FieldDef>(key: K, value: FieldDef[K]) =>
    onChange({ ...field, [key]: value });
  const kind = VALUE_KIND_OF[field.type];

  if (kind === 'text')
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Setting label="Shortest answer (characters)">
            <NumberField value={field.minLength} min={0} onChange={(n) => set('minLength', n)} />
          </Setting>
          <Setting
            label="Longest answer (characters)"
            hint={`Empty: ${field.type === 'textarea' ? 2000 : 200}.`}
          >
            <NumberField value={field.maxLength} min={1} onChange={(n) => set('maxLength', n)} />
          </Setting>
        </div>
        {field.key === 'accountNumber' ? (
          <p className="text-sm text-muted-foreground">
            The account number must start with 7 and have 13 digits (fixed).
          </p>
        ) : (
          <>
            <Setting
              label="Pattern the answer must match"
              hint="A regular expression, e.g. ^\d{10}$ for ten digits. Capitals do not matter."
            >
              <Input
                className="font-mono"
                value={field.pattern ?? ''}
                onChange={(e) => set('pattern', e.target.value || null)}
              />
            </Setting>
            {field.pattern ? (
              <LocalizedInput
                label="What the pattern expects (shown when the answer does not match)"
                required
                value={field.patternMessage}
                onChange={(patternMessage) => set('patternMessage', patternMessage)}
              />
            ) : null}
          </>
        )}
      </div>
    );

  if (kind === 'number')
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <Setting label="Smallest" hint={field.type === 'money' ? 'Empty: 0.' : undefined}>
          <NumberField value={field.min} onChange={(n) => set('min', n)} />
        </Setting>
        <Setting label="Largest">
          <NumberField value={field.max} onChange={(n) => set('max', n)} />
        </Setting>
        {field.type === 'number' ? (
          <label className="flex items-center gap-2 pt-7 text-sm">
            <Checkbox
              checked={field.integer}
              onCheckedChange={(on) => set('integer', on === true)}
            />
            Whole numbers only
          </label>
        ) : null}
      </div>
    );

  if (kind === 'date')
    return (
      <Setting
        label="Dates accepted"
        hint="Finer limits (e.g. at least 6 months ago) belong in the criteria."
      >
        <Select
          value={field.dateLimit}
          onValueChange={(v) => set('dateLimit', v as FieldDef['dateLimit'])}
        >
          <SelectTrigger className="sm:w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DATE_LIMITS.map((limit) => (
              <SelectItem key={limit} value={limit}>
                {DATE_LIMIT_LABELS[limit]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Setting>
    );

  if (kind === 'choice' || kind === 'choices')
    return <ChoiceSettings field={field} options={options} onChange={onChange} />;

  if (kind === 'files') {
    const logo = field.key === 'logo';
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <Setting label="Accepts">
          <div className="space-y-2 pt-1">
            {FILE_KINDS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={logo}
                  checked={field.accept.includes(k)}
                  onCheckedChange={(on) =>
                    set('accept', on ? [...field.accept, k] : field.accept.filter((a) => a !== k))
                  }
                />
                {FILE_KIND_LABELS[k]}
              </label>
            ))}
          </div>
        </Setting>
        <Setting label="Most files">
          <NumberField
            value={field.maxFiles}
            min={1}
            onChange={(n) =>
              set('maxFiles', Math.min(MAX_FILES_PER_FIELD, Math.max(1, Math.round(n ?? 1))))
            }
          />
        </Setting>
        <Setting label="Largest file (MB)" hint={`At most ${MAX_FILE_MB} MB.`}>
          <NumberField
            value={field.maxSizeMb}
            min={0.1}
            step={0.5}
            onChange={(n) => set('maxSizeMb', Math.min(MAX_FILE_MB, Math.max(0.1, n ?? 5)))}
          />
        </Setting>
      </div>
    );
  }
  return null;
}

function ChoiceSettings({
  field,
  options,
  onChange,
}: Readonly<{ field: FieldDef; options: BuilderOptions; onChange: (field: FieldDef) => void }>) {
  const source: OptionSource = field.options ?? { kind: 'static', options: [] };
  const setSource = (next: OptionSource) => onChange({ ...field, options: next });
  const locked = field.key === 'branchId';
  const list =
    source.kind === 'referenceData'
      ? options.referenceLists.find((l) => l.code === source.typeCode)
      : null;
  const count =
    source.kind === 'productCategories'
      ? options.productCategories.length
      : source.kind === 'branches'
        ? options.branches.length
        : source.kind === 'districts'
          ? options.districts.length
          : (list?.items.length ?? null);

  return (
    <div className="space-y-4">
      <Setting
        label="Choices come from"
        hint={
          source.kind === 'static'
            ? 'Typed here.'
            : 'Kept up to date where they are managed: applicants always see the current list.'
        }
      >
        <Select
          value={source.kind}
          disabled={locked}
          onValueChange={(kind) =>
            setSource(
              kind === 'static'
                ? { kind: 'static', options: [{ value: 'option1', label: text('Option 1') }] }
                : kind === 'referenceData'
                  ? { kind: 'referenceData', typeCode: options.referenceLists[0]?.code ?? '' }
                  : ({ kind } as OptionSource),
            )
          }
        >
          <SelectTrigger className="sm:w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OPTION_SOURCES.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {OPTION_SOURCE_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Setting>

      {source.kind === 'referenceData' ? (
        <Setting
          label="Reference data list"
          hint="Lists are managed under Reference data (Administration)."
        >
          <Select
            value={source.typeCode || undefined}
            onValueChange={(typeCode) => setSource({ kind: 'referenceData', typeCode })}
          >
            <SelectTrigger className="sm:w-80">
              <SelectValue placeholder="Pick a list" />
            </SelectTrigger>
            <SelectContent>
              {options.referenceLists.map((l) => (
                <SelectItem key={l.code} value={l.code}>
                  {l.name} ({l.items.length})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
      ) : null}

      {source.kind !== 'static' && count != null ? (
        <p className="text-sm text-muted-foreground">
          {count === 0 ? (
            <span className="font-medium text-destructive">No active choices right now.</span>
          ) : (
            `${count} choice${count === 1 ? '' : 's'} available today.`
          )}
        </p>
      ) : null}

      {source.kind === 'static' ? (
        <StaticOptions
          options={source.options}
          onChange={(next) => setSource({ kind: 'static', options: next })}
        />
      ) : null}

      {field.type === 'multiselect' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Setting label="Fewest choices">
            <NumberField
              value={field.minSelected}
              min={0}
              onChange={(n) => onChange({ ...field, minSelected: n })}
            />
          </Setting>
          <Setting label="Most choices">
            <NumberField
              value={field.maxSelected}
              min={1}
              onChange={(n) => onChange({ ...field, maxSelected: n })}
            />
          </Setting>
        </div>
      ) : null}
    </div>
  );
}

function StaticOptions({
  options,
  onChange,
}: Readonly<{ options: Option[]; onChange: (options: Option[]) => void }>) {
  const set = (index: number, option: Option) =>
    onChange(options.map((o, i) => (i === index ? option : o)));
  const move = (index: number, by: -1 | 1) => {
    const next = [...options];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    onChange(next);
  };
  const taken = new Set(options.map((o) => o.value));
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_1.4fr_1.4fr_auto] gap-2 px-1 text-xs font-medium text-muted-foreground">
        <span>Value (stored)</span>
        <span>English</span>
        <span>Amharic</span>
        <span className="w-[104px]" />
      </div>
      {options.map((option, index) => (
        <div key={index} className="grid grid-cols-[1fr_1.4fr_1.4fr_auto] items-center gap-2">
          <Input
            className="h-9 font-mono text-xs"
            value={option.value}
            onChange={(e) =>
              set(index, { ...option, value: e.target.value.replace(/[^\w.-]/g, '') })
            }
          />
          <Input
            className="h-9"
            value={option.label.en}
            onChange={(e) =>
              set(index, { ...option, label: { ...option.label, en: e.target.value } })
            }
          />
          <Input
            className="h-9"
            lang="am"
            value={option.label.am}
            onChange={(e) =>
              set(index, { ...option, label: { ...option.label, am: e.target.value } })
            }
          />
          <div className="flex">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-8"
              disabled={index === 0}
              onClick={() => move(index, -1)}
              aria-label="Move up"
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-8"
              disabled={index === options.length - 1}
              onClick={() => move(index, 1)}
              aria-label="Move down"
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-8 hover:text-destructive"
              onClick={() => onChange(options.filter((_, i) => i !== index))}
              aria-label="Remove choice"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          let n = options.length + 1;
          while (taken.has(`option${n}`)) n += 1;
          onChange([...options, { value: `option${n}`, label: text(`Option ${n}`) }]);
        }}
      >
        <Plus className="mr-1 h-4 w-4" /> Add a choice
      </Button>
      {options.length === 0 ? (
        <Alert variant="destructive">
          <AlertDescription>Add at least one choice.</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
