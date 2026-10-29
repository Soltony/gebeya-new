// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp } from '@/testing/render';
import { PhoneVerification } from './phone-verification';

const sent = { phone: '2519****3344', expiresInSeconds: 300, resendInSeconds: 60 };

async function requestCode() {
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '0911223344' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
  await screen.findByRole('button', { name: 'Verify' });
}

describe('PhoneVerification', () => {
  it('shows and fills in the code the backend hands over in test mode (no SMS gateway)', async () => {
    const api = mockApi({
      'POST /api/store/auth/code': { ...sent, devCode: '482913' },
      'POST /api/store/auth/verify': { phone: '251911223344' },
    });
    const onVerified = vi.fn();
    renderApp(<PhoneVerification onVerified={onVerified} />);

    await requestCode();
    expect(screen.getByRole('note').textContent).toMatch(/Test mode: no SMS was sent.*482913/);

    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith('251911223344'));
    expect(api.calls.find((c) => c.path === '/api/store/auth/verify')?.body).toEqual({
      phone: '251911223344',
      code: '482913',
    });
  });

  it('shows no test-mode note and fills nothing in when the code went by SMS', async () => {
    mockApi({ 'POST /api/store/auth/code': sent });
    renderApp(<PhoneVerification />);

    await requestCode();
    expect(screen.queryByRole('note')).toBeNull();
    expect((screen.getByRole('button', { name: 'Verify' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
