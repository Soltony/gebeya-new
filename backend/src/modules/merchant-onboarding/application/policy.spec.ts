import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  blankField,
  blankRule,
  describeCondition,
  orderedFields,
  parsePolicy,
  policySchema,
  type RegistrationPolicy,
} from './policy.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const base = (): RegistrationPolicy => policySchema.parse(DEFAULT_POLICY);

/** The problems of a policy changed by `change` (an empty list: it publishes). */
function problemsAfter(change: (policy: RegistrationPolicy) => void) {
  const policy = clone(base());
  change(policy);
  const result = parsePolicy(policy);
  return result.ok ? [] : result.problems;
}

describe('registration policy', () => {
  it('ships a template that publishes as it is, closed', () => {
    const result = parsePolicy(DEFAULT_POLICY);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.policy.open).toBe(false);
      expect(result.policy.fields.length).toBeGreaterThan(20);
      expect(result.policy.rules.some((r) => r.onFail === 'DECLINE')).toBe(true);
    }
  });

  it('fills defaults for what an older version did not store', () => {
    const { decision: _d, approval: _a, ...older } = clone(DEFAULT_POLICY);
    const parsed = policySchema.parse(older);
    expect(parsed.decision).toMatchObject({
      autoDecline: true,
      autoApprove: false,
      dualControl: true,
    });
    expect(parsed.approval).toMatchObject({ roleName: 'Merchant', createUser: true });
  });

  it('ships merchant terms that the confirmation links to', () => {
    const policy = base();
    expect(policy.terms.title.en).toBe('Gebeya merchant terms');
    expect(policy.terms.body.en).toContain('1. Your information.');
    expect(policy.terms.body.am).not.toBe('');
    expect(policy.fields.find((f) => f.key === 'termsAccepted')?.showTerms).toBe(true);
  });

  it('reads a version stored before terms existed as having none', () => {
    const older = clone(DEFAULT_POLICY) as Record<string, unknown> & {
      fields: Array<Record<string, unknown>>;
    };
    delete older['terms'];
    for (const field of older.fields) delete field['showTerms'];
    const parsed = parsePolicy(older);
    expect(parsed).toMatchObject({ ok: true });
    if (parsed.ok) {
      expect(parsed.policy.terms).toEqual({ title: { en: '', am: '' }, body: { en: '', am: '' } });
      expect(parsed.policy.fields.every((f) => !f.showTerms)).toBe(true);
    }
  });

  it('refuses a question linking to terms that are not written', () => {
    expect(
      problemsAfter((p) => {
        p.terms.body = { en: '', am: '' };
      }),
    ).toEqual([expect.stringContaining('Links to the merchant terms: write them first')]);
    expect(
      problemsAfter((p) => {
        p.terms.body = { en: '', am: '' };
        p.fields.find((f) => f.key === 'termsAccepted')!.showTerms = false;
      }),
    ).toEqual([]);
  });

  it('keeps the questions that become the merchant', () => {
    expect(
      problemsAfter((p) => {
        p.fields = p.fields.filter((f) => f.key !== 'email');
      }),
    ).toEqual([expect.stringContaining('"email" question')]);
    expect(
      problemsAfter((p) => {
        p.fields.find((f) => f.key === 'businessName')!.required = false;
      }),
    ).toEqual([expect.stringContaining('always required')]);
    expect(
      problemsAfter((p) => {
        p.fields.find((f) => f.key === 'accountNumber')!.type = 'number';
      }),
    ).toEqual([expect.stringContaining('Must stay a "text" question')]);
    // Optional core questions may be turned off.
    expect(
      problemsAfter((p) => {
        p.fields.find((f) => f.key === 'logo')!.enabled = false;
        p.fields.find((f) => f.key === 'branchId')!.enabled = false;
      }),
    ).toEqual([]);
  });

  it('refuses duplicate keys and unknown sections', () => {
    expect(
      problemsAfter((p) => {
        p.fields.push({ ...p.fields[1]!, label: { en: 'Again', am: '' } });
      }),
    ).toEqual([expect.stringContaining('Two questions have the key "businessType"')]);
    expect(
      problemsAfter((p) => {
        p.fields[1]!.section = 'nowhere';
      }),
    ).toEqual([expect.stringContaining('Its section does not exist')]);
  });

  it('lets "show when" use only questions above, never facts', () => {
    expect(
      problemsAfter((p) => {
        // vatRegistered comes after businessType: a later question.
        p.fields.find((f) => f.key === 'businessType')!.visibleWhen = {
          type: 'test',
          field: 'vatRegistered',
          operator: 'isTrue',
        };
      }),
    ).toEqual([expect.stringContaining('not a question above this one')]);
    expect(
      problemsAfter((p) => {
        p.fields.find((f) => f.key === 'city')!.requiredWhen = {
          type: 'test',
          fact: 'isCustomer',
          operator: 'isTrue',
        };
      }),
    ).toEqual([expect.stringContaining('can only test questions')]);
  });

  it('checks operators and what they compare against', () => {
    const rule = (requirement: unknown) =>
      problemsAfter((p) => {
        p.rules[0]!.requirement = requirement as never;
      });
    expect(rule({ type: 'test', field: 'monthlySales', operator: 'atLeastAgo', value: 3 })).toEqual(
      [expect.stringContaining('does not apply to monthlySales')],
    );
    expect(rule({ type: 'test', field: 'monthlySales', operator: 'gte' })).toEqual([
      expect.stringContaining('Enter a number'),
    ]);
    expect(rule({ type: 'test', field: 'tin', operator: 'matches', value: '([' })).toEqual([
      expect.stringContaining('valid pattern'),
    ]);
    expect(rule({ type: 'test', field: 'nothing', operator: 'isSet' })).toEqual([
      expect.stringContaining('Unknown question'),
    ]);
    expect(rule({ type: 'test', fact: 'declinedApplications', operator: 'lte', value: 2 })).toEqual(
      [],
    );
    expect(rule({ type: 'group', match: 'all', conditions: [] })).toEqual([
      expect.stringContaining('A group has no tests'),
    ]);
  });

  it('refuses a broken pattern and a decline mark above the approval mark', () => {
    expect(
      problemsAfter((p) => {
        p.fields.find((f) => f.key === 'tin')!.pattern = '(unclosed';
      }),
    ).toEqual([expect.stringContaining('not a valid regular expression')]);
    expect(
      problemsAfter((p) => {
        p.decision.scoring = { enabled: true, declineBelow: 60, approveFrom: 40 };
      }),
    ).toEqual([expect.stringContaining('score that declines is above')]);
  });

  it('orders questions section by section', () => {
    const policy = base();
    const keys = orderedFields(policy).map((f) => f.key);
    expect(keys.indexOf('businessName')).toBeLessThan(keys.indexOf('region'));
    expect(keys.indexOf('region')).toBeLessThan(keys.indexOf('contactName'));
    expect(keys.at(-1)).toBe('termsAccepted');
  });

  it('describes conditions in words', () => {
    const policy = base();
    expect(describeCondition(policy.rules[0]!.requirement, policy)).toBe(
      'When did your business start operating? is at least 6 months ago',
    );
    expect(
      describeCondition(
        {
          type: 'group',
          match: 'any',
          negate: true,
          conditions: [
            { type: 'test', field: 'businessType', operator: 'oneOf', value: ['PLC', 'SHARE'] },
            { type: 'test', fact: 'hasNplLoan', operator: 'isTrue' },
          ],
        },
        policy,
      ),
    ).toBe(
      'not (Type of business is one of Private limited company (PLC), Share company or The applicant is listed as non-performing (NPL) — yes)',
    );
  });

  it('builds blank questions and rules that parse', () => {
    const policy = base();
    expect(blankField('newQuestion', 'multiselect', 'business').options?.kind).toBe('static');
    expect(blankRule('r-new', policy).requirement.type).toBe('group');
  });
});
