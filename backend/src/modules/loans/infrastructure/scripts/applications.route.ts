/* Moved from gebeya/src/app/api/applications/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { z } from 'zod';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const applicationSchema = z.object({
  borrowerId: z.string(),
  productId: z.string(),
  loanAmount: z.number().optional(), // Added to capture amount from calculator
});

/** POST /api/applications — the borrower opens a loan application. */
export function applicationsRoute(deps: ScriptDeps) {
  const { prisma, console, requireMiniAppAuthContext, assertBorrowerMatches } = deps;
  async function POST(req: NextRequest) {
    try {
      const body = await req.json();
      const { borrowerId, productId, loanAmount } = applicationSchema.parse(body);
      // Applications are opened for the signed-in borrower only.
      assertBorrowerMatches(borrowerId, await requireMiniAppAuthContext());

      const product = await prisma.loanProduct.findUnique({
        where: { id: productId },
      });

      if (!product) {
        return NextResponse.json({ error: 'Product not found' }, { status: 404 });
      }

      // Ensure the borrower exists before creating an application
      const borrower = await prisma.borrower.findUnique({
        where: { id: borrowerId },
      });

      if (!borrower) {
        return NextResponse.json({ error: 'Borrower not found' }, { status: 404 });
      }

      // If no reusable application is found, create a new one.
      const newApplication = await prisma.loanApplication.create({
        data: {
          borrower: { connect: { id: borrowerId } },
          product: { connect: { id: productId } },
          loanAmount: loanAmount,
          status: 'APPROVED',
        },
      });

      return NextResponse.json(newApplication, { status: 201 });
    } catch (error) {
      if (error instanceof MiniAppAuthError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues }, { status: 400 });
      }
      console.error('Error in POST /api/applications:', error);
      const errorMessage = (error as Error).message || 'Internal Server Error';
      return NextResponse.json({ error: errorMessage }, { status: 500 });
    }
  }

  return { POST };
}

export type ApplicationsRoute = ReturnType<typeof applicationsRoute>;
