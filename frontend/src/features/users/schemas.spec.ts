import { describe, expect, it } from 'vitest';
import {
  createUserFormSchema,
  createUserSchema,
  importUserSchema,
  updateUserFormSchema,
} from './schemas';

const form = {
  fullName: 'Abebe Kebede',
  phoneNumber: '0911000002',
  email: 'abebe@nib.et',
  password: 'Harbor-Lights#77q',
  branchCode: '',
  loanProviderId: 'p1',
  merchantId: '',
  role: 'MERCHANT',
};

describe('new user form', () => {
  it('turns the phone into the sign-in name and the role into the roles list', () => {
    const parsed = createUserFormSchema().parse({ ...form, confirmPassword: form.password });
    expect(parsed).toEqual({
      fullName: 'Abebe Kebede',
      phoneNumber: '0911000002',
      username: '0911000002',
      email: 'abebe@nib.et',
      password: 'Harbor-Lights#77q',
      branchCode: null,
      loanProviderId: 'p1',
      merchantId: null,
      roles: ['MERCHANT'],
    });
    // The confirmation is never sent, and the body is what the API schema accepts.
    expect(parsed).not.toHaveProperty('confirmPassword');
    expect(createUserSchema().safeParse(parsed).success).toBe(true);
  });

  it('rejects a mismatch on the confirmation field', () => {
    const result = createUserFormSchema().safeParse({
      ...form,
      confirmPassword: 'Harbor-Lights#77',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['confirmPassword'],
      message: 'validation.passwordMismatch',
    });
  });

  it('requires the confirmation, a Gebeya phone number and a role', () => {
    const result = createUserFormSchema().safeParse({
      ...form,
      confirmPassword: '',
      phoneNumber: '+251911000002',
      role: '',
    });
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(
      expect.arrayContaining(['confirmPassword', 'phoneNumber', 'role']),
    );
  });
});

describe('users API schemas', () => {
  it('keep the phone number as the sign-in name', () => {
    const body = {
      username: '0911000002',
      phoneNumber: '0911000003',
      email: 'abebe@nib.et',
      fullName: 'Abebe Kebede',
      password: 'Harbor-Lights#77q',
      roles: ['MERCHANT'],
    };
    expect(createUserSchema().safeParse(body).error?.issues[0]).toMatchObject({
      path: ['phoneNumber'],
      message: 'validation.signInPhone',
    });
    expect(createUserSchema().safeParse({ ...body, roles: ['A', 'B'] }).success).toBe(false);
  });

  it('edit form sends one role; import rows carry a role code', () => {
    expect(
      updateUserFormSchema().parse({
        version: 2,
        fullName: 'Abebe Kebede',
        email: 'abebe@nib.et',
        phoneNumber: '912345678',
        status: 'ACTIVE',
        role: 'MERCHANT',
        loanProviderId: '',
      }),
    ).toMatchObject({ roles: ['MERCHANT'], loanProviderId: null });
    expect(
      importUserSchema().parse({
        fullName: 'Abebe Kebede',
        email: 'abebe@nib.et',
        phoneNumber: '0911000002',
        role: 'merchant',
      }),
    ).toMatchObject({ role: 'MERCHANT' });
  });
});
