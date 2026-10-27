/* Moved from gebeya/src/app/api/npl-borrowers/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/npl-borrowers — borrowers flagged NPL. */
export function nplBorrowersRoute(deps: ScriptDeps) {
  const { prisma, console, getSession, getUserFromSession } = deps;
  async function GET(req: NextRequest) {
    const session = await getSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    const user = await getUserFromSession({ allowRefresh: false });
    if (!user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!user.permissions?.['npl']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const borrowers = await prisma.borrower.findMany({
        where: {
          status: 'NPL',
        },
        include: {
          loans: {
            where: {
              repaymentStatus: 'Unpaid',
            },
            select: {
              loanAmount: true,
              dueDate: true,
              repaymentStatus: true,
            },
          },
        },
      });
      return NextResponse.json(borrowers);
    } catch (error) {
      console.error('Failed to fetch NPL borrowers:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type NplBorrowersRoute = ReturnType<typeof nplBorrowersRoute>;
