'use client';

import { useTranslations } from 'next-intl';
import { StatusBadge, type BadgeTone } from '@/shared/ui/badge';
import type { UserStatus } from '../types';

const TONES: Record<UserStatus | 'DELETED', BadgeTone> = {
  ACTIVE: 'success',
  LOCKED: 'warning',
  DISABLED: 'danger',
  PENDING_ACTIVATION: 'info',
  DELETED: 'neutral',
};

/** A deleted account shows as Deleted, whatever status it had (it cannot sign in). */
export function UserStatusBadge({
  status,
  deleted = false,
}: Readonly<{ status: UserStatus; deleted?: boolean }>) {
  const t = useTranslations('users.status');
  const shown = deleted ? 'DELETED' : status;
  return <StatusBadge status={shown} map={TONES} label={t(shown)} />;
}
