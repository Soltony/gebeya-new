'use client';

/* Moved from gebeya/src/hooks/use-permissions.tsx; imports adapted to AppCore. */
import { useMemo } from 'react';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import { hasPermission, hasPermissionForEntity } from '@/shared/gebeya/lib/permissions';
import type { PermissionSet } from '@/shared/gebeya/lib/permissions';

export function usePermissions() {
  const { currentUser } = useAuth();

  const api = useMemo(() => {
    return {
      canModule: (moduleKey: string, action: PermissionSet) =>
        hasPermission(currentUser, moduleKey, action),
      canEntity: (entityType: string, action: PermissionSet) =>
        hasPermissionForEntity(currentUser, entityType, action),
      entityActions: (entityType: string) => ({
        read: hasPermissionForEntity(currentUser, entityType, 'read'),
        create: hasPermissionForEntity(currentUser, entityType, 'create'),
        update: hasPermissionForEntity(currentUser, entityType, 'update'),
        delete: hasPermissionForEntity(currentUser, entityType, 'delete'),
        approve: hasPermissionForEntity(currentUser, entityType, 'approve'),
      }),
    };
  }, [currentUser]);

  return api;
}
