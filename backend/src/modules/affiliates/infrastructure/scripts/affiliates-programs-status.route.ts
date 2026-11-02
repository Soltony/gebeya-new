/* Moved from gebeya/src/app/api/affiliates/programs/status/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { z } from 'zod';
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { AffiliateError, programsScript } from '#modules/affiliates/infrastructure/scripts/programs.script.js';
import { requestsScript } from '#modules/affiliates/infrastructure/scripts/requests.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const body = z.object({
  programId: z.string().min(1),
  action: z.enum(['PAUSE', 'RESUME']),
});

/**
 * /api/affiliates/programs/status — pausing takes effect immediately (it only
 * reduces spending). Resuming restarts spending, so it goes through approval.
 */
export function affiliatesProgramsStatusRoute(deps: ScriptDeps) {
  const { prisma } = deps;
  const { pauseProgram } = programsScript(deps);
  const { affiliateErrorResponse, createAffiliateChangeRequest, requireAffiliateUser } = requestsScript(deps);

  async function POST(req: NextRequest) {
    const auth = await requireAffiliateUser('update');
    if (auth.response) return auth.response;

    try {
      const { programId, action } = body.parse(await req.json());
      if (action === 'PAUSE') {
        await pauseProgram(programId, auth.user.id);
        return NextResponse.json({ success: true });
      }

      const program = await prisma.affiliateProgram.findUnique({ where: { id: programId } });
      if (!program) throw new AffiliateError('Program not found.', 404);
      if (program.status !== 'PAUSED') throw new AffiliateError('Only a paused program can be resumed.', 409);
      const change = await createAffiliateChangeRequest(auth.user, {
        entityType: 'AffiliateProgram',
        entityId: program.id,
        changeType: 'UPDATE',
        payload: {
          original: { name: program.name, status: 'PAUSED' },
          updated: { name: program.name, status: 'ACTIVE' },
        },
      });
      return NextResponse.json({ changeId: change.id }, { status: 201 });
    } catch (error) {
      return affiliateErrorResponse(error, 'POST /api/affiliates/programs/status');
    }
  }

  return { POST };
}

export type AffiliatesProgramsStatusRoute = ReturnType<typeof affiliatesProgramsStatusRoute>;
