/* Moved from gebeya/src/app/api/roles/route.ts. Only the list remains (the Districts
   page picks the branch role from it): roles are created, edited and deleted on
   Roles & permissions (AppCore roles module), which replaced the Access Control
   screen. Deleted roles are not listed. */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** /api/roles — roles and their module flags. */
export function rolesRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;
  async function GET() {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['access-control']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const roles = await prisma.role.findMany({
        where: { deletedAt: null },
        orderBy: {
          name: 'asc',
        },
      });

      // Prisma stores permissions as a JSON string, so we need to parse it.
      const formattedRoles = roles.map((role) => ({
        ...role,
        permissions: JSON.parse(role.permissions),
      }));

      return NextResponse.json(formattedRoles);
    } catch (error) {
      console.error('Error fetching roles:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type RolesRoute = ReturnType<typeof rolesRoute>;
