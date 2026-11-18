'use client';

import { useOnboardingVocab } from './use-vocab';
import { useLocale, useTranslations } from 'next-intl';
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
  FIELD_TYPES,
  FILE_KINDS,
  MAX_FILE_MB,
  MAX_FILES_PER_FIELD,
  OPTION_SOURCES,
  VALUE_KIND_OF,
  isCoreField,
  type CoreFieldKey,
  text,
  type FieldDef,
  type FieldType,
  type Option,
  type OptionSource,
  type RegistrationPolicy,
  inLocale,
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
  const locale = useLocale();
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.questionSheet');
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
        <SheetTitle>{inLocale(field.label, locale) || t('question')}</SheetTitle>
        <SheetDescription>
          {core
            ? t('builtInQuestionIt', { becomes: vocab.becomes(field.key as CoreFieldKey) })
            : t('aQuestionOfYour')}
        </SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Setting label={t('type')}>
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
                  {vocab.fieldType(type)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
        <Setting
          label={t('key')}
          hint={keyEditable ? t('lettersAndDigitsStarting') : t('fixedAnswersAreStored')}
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
        <Setting label={t('section')}>
          <Select value={field.section} onValueChange={(section) => set('section', section)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {policy.sections.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {inLocale(s.title, locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Setting>
      </div>

      <LocalizedInput
        label={field.type === 'checkbox' ? t('statementTheApplicantTicks') : t('question')}
        required
        value={field.label}
        onChange={(label) => set('label', label)}
        multiline={field.type === 'checkbox'}
      />
      <LocalizedInput
        label={t('helpText')}
        value={field.help}
        onChange={(help) => set('help', help)}
        multiline
        rows={2}
        hint={t('shownUnderTheQuestion')}
      />
      {TEXT_TYPES.includes(field.type) || kind === 'number' ? (
        <LocalizedInput
          label={t('placeholder')}
          value={field.placeholder}
          onChange={(placeholder) => set('placeholder', placeholder)}
        />
      ) : null}

      <Separator />

      <div className="grid gap-4 sm:grid-cols-2">
        <SwitchSetting
          label={t('asked')}
          hint={fixed ? t('alwaysAsked2') : t('offNotAskedCriteria')}
          checked={field.enabled}
          disabled={fixed}
          onChange={(enabled) => set('enabled', enabled)}
        />
        <SwitchSetting
          label={field.type === 'checkbox' ? t('mustBeTicked') : t('required')}
          hint={fixed ? t('alwaysRequired') : t('applicantsCannotSubmitWithout')}
          checked={field.required}
          disabled={fixed}
          onChange={(required) => set('required', required)}
        />
        {field.type === 'checkbox' ? (
          <SwitchSetting
            label={t('linkToTheMerchant')}
            hint={t('showsReadTheMerchant')}
            checked={field.showTerms}
            onChange={(showTerms) => set('showTerms', showTerms)}
          />
        ) : null}
      </div>

      {!fixed ? (
        <>
          <Setting label={t('showWhen')} hint={t('askedOnlyWhenThis')}>
            <ConditionEditor
              value={field.visibleWhen}
              onChange={(visibleWhen) => set('visibleWhen', visibleWhen)}
              context={context}
              allowEmpty
              emptyLabel={t('alwaysAsked')}
            />
          </Setting>
          {!field.required ? (
            <Setting label={t('requiredWhen')} hint={t('requiredOnlyWhenThis')}>
              <ConditionEditor
                value={field.requiredWhen}
                onChange={(requiredWhen) => set('requiredWhen', requiredWhen)}
                context={context}
                allowEmpty
                emptyLabel={t('neverRequired')}
              />
            </Setting>
          ) : null}
        </>
      ) : null}

      <Separator />

      <TypeSettings field={field} options={options} onChange={onChange} />

      <Setting label={t('noteForReviewers')} hint={t('neverShownToApplicants')}>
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
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.questionSheet');
  const set = <K extends keyof FieldDef>(key: K, value: FieldDef[K]) =>
    onChange({ ...field, [key]: value });
  const kind = VALUE_KIND_OF[field.type];

  if (kind === 'text')
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Setting label={t('shortestAnswerCharacters')}>
            <NumberField value={field.minLength} min={0} onChange={(n) => set('minLength', n)} />
          </Setting>
          <Setting
            label={t('longestAnswerCharacters')}
            hint={t('empty', { value: field.type === 'textarea' ? 2000 : 200 })}
          >
            <NumberField value={field.maxLength} min={1} onChange={(n) => set('maxLength', n)} />
          </Setting>
        </div>
        {field.key === 'accountNumber' ? (
          <p className="text-sm text-muted-foreground">{t('theAccountNumberMust')}</p>
        ) : (
          <>
            <Setting label={t('patternTheAnswerMust')} hint={t('aRegularExpressionE')}>
              <Input
                className="font-mono"
                value={field.pattern ?? ''}
                onChange={(e) => set('pattern', e.target.value || null)}
              />
            </Setting>
            {field.pattern ? (
              <LocalizedInput
                label={t('whatThePatternExpects')}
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
        <Setting label={t('smallest')} hint={field.type === 'money' ? t('empty0') : undefined}>
          <NumberField value={field.min} onChange={(n) => set('min', n)} />
        </Setting>
        <Setting label={t('largest')}>
          <NumberField value={field.max} onChange={(n) => set('max', n)} />
        </Setting>
        {field.type === 'number' ? (
          <label className="flex items-center gap-2 pt-7 text-sm">
            <Checkbox
              checked={field.integer}
              onCheckedChange={(on) => set('integer', on === true)}
            />
            {t('wholeNumbersOnly')}
          </label>
        ) : null}
      </div>
    );

  if (kind === 'date')
    return (
      <Setting label={t('datesAccepted')} hint={t('finerLimitsEG')}>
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
                {vocab.dateLimit(limit)}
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
        <Setting label={t('accepts')}>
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
                {vocab.fileKind(k)}
              </label>
            ))}
          </div>
        </Setting>
        <Setting label={t('mostFiles')}>
          <NumberField
            value={field.maxFiles}
            min={1}
            onChange={(n) =>
              set('maxFiles', Math.min(MAX_FILES_PER_FIELD, Math.max(1, Math.round(n ?? 1))))
            }
          />
        </Setting>
        <Setting label={t('largestFileMb')} hint={t('atMostMb', { MAX_FILE_MB })}>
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
  const vocab = useOnboardingVocab();
  const t = useTranslations('merchantOnboarding.questionSheet');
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
        label={t('choicesComeFrom')}
        hint={source.kind === 'static' ? t('typedHere') : t('keptUpToDate')}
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
                {vocab.optionSource(kind)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Setting>

      {source.kind === 'referenceData' ? (
        <Setting label={t('referenceDataList')} hint={t('listsAreManagedUnder')}>
          <Select
            value={source.typeCode || undefined}
            onValueChange={(typeCode) => setSource({ kind: 'referenceData', typeCode })}
          >
            <SelectTrigger className="sm:w-80">
              <SelectValue placeholder={t('pickAList')} />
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
            <span className="font-medium text-destructive">{t('noActiveChoicesRight')}</span>
          ) : (
            t('choiceAvailableToday', { count })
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
          <Setting label={t('fewestChoices')}>
            <NumberField
              value={field.minSelected}
              min={0}
              onChange={(n) => onChange({ ...field, minSelected: n })}
            />
          </Setting>
          <Setting label={t('mostChoices')}>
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
  const t = useTranslations('merchantOnboarding.questionSheet');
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
        <span>{t('valueStored')}</span>
        <span>{t('english')}</span>
        <span>{t('amharic')}</span>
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
              aria-label={t('moveUp')}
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
              aria-label={t('moveDown')}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-8 hover:text-destructive"
              onClick={() => onChange(options.filter((_, i) => i !== index))}
              aria-label={t('removeChoice')}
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
        <Plus className="mr-1 h-4 w-4" /> {t('addAChoice')}
      </Button>
      {options.length === 0 ? (
        <Alert variant="destructive">
          <AlertDescription>{t('addAtLeastOne')}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
