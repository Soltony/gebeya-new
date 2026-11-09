/* Moved from gebeya/src/app/api/applications/documents/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { z } from 'zod';
import { checkUpload } from '#core/domain/uploads.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const MAX_FILE_SIZE = 10 * 1024 * 1024;

/** POST /api/applications/documents — upload a required document (PDF/JPG/PNG, 10 MB) for an application. */
export function applicationDocumentsRoute(deps: ScriptDeps) {
  const {
    prisma,
    createAuditLog,
    console,
    getPhoneNumbersForAccount,
    getUserFromSession,
    requireMiniAppAuthContext,
    isMiniAppBypassEnabled,
  } = deps;
  // 10 MB

  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    // In a real app, you'd check for a borrower session here. For now, we'll allow it.
    // For admin upload, check user permissions. Assuming admins might upload on behalf of users.
    if (user && !user.permissions?.['applications']?.update) {
      return NextResponse.json({ error: 'Not authorized for this action' }, { status: 403 });
    }

    try {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      const applicationId = formData.get('applicationId') as string | null;
      const requiredDocId = formData.get('requiredDocId') as string | null;

      if (!file || !applicationId || !requiredDocId) {
        return NextResponse.json(
          { error: 'File, application ID, and required document ID are required' },
          { status: 400 },
        );
      }

      // **Security: File Type & Size Validation** — what the file is comes from its
      // first bytes (not the browser's word), its name may not hide another
      // extension ("x.php.pdf"), and the name kept is rebuilt from the real type.
      const buffer = Buffer.from(await file.arrayBuffer());
      const upload = checkUpload({
        bytes: buffer,
        name: file.name,
        claimedType: file.type,
        allowed: ['pdf', 'jpeg', 'png'],
        maxBytes: MAX_FILE_SIZE,
      });
      if (!upload.ok) {
        return NextResponse.json(
          { error: `${upload.message} Allowed types are: PDF, JPG, PNG (up to 10 MB).` },
          { status: 400 },
        );
      }

      // **Authorization: Check if user can update this application**
      const application = await prisma.loanApplication.findUnique({
        where: { id: applicationId },
        select: { borrowerId: true },
      });

      if (!application) {
        return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
      }
      // Only the borrower's own applications.
      const miniAppCtx = await requireMiniAppAuthContext().catch(() => null);
      if (
        !miniAppCtx ||
        (!isMiniAppBypassEnabled() &&
          !(await getPhoneNumbersForAccount(miniAppCtx.borrowerId)).includes(
            String(application.borrowerId),
          ))
      ) {
        return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
      }

      // The actor is the borrower associated with the application.
      const actorId = application.borrowerId;

      const base64Content = buffer.toString('base64');
      const dataUri = `data:${upload.mime};base64,${base64Content}`;

      const upsertData = {
        loanApplicationId: applicationId,
        requiredDocumentId: requiredDocId,
        fileName: upload.name,
        fileType: upload.mime,
        fileContent: dataUri,
        status: 'PENDING', // Reset status on new upload
      };

      const newUpload = await prisma.uploadedDocument.upsert({
        where: {
          loanApplicationId_requiredDocumentId: {
            loanApplicationId: applicationId,
            requiredDocumentId: requiredDocId,
          },
        },
        update: upsertData,
        create: upsertData,
      });

      // After all documents are submitted, the status could be updated.
      // For now, we'll let the user manually submit for review.

      await createAuditLog({
        actorId: actorId,
        action: 'DOCUMENT_UPLOADED',
        entity: 'LOAN_APPLICATION',
        entityId: applicationId,
        details: { documentName: upload.name, requiredDocumentId: requiredDocId },
      });

      return NextResponse.json(newUpload, { status: 201 });
    } catch (error) {
      console.error('Error uploading document:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { POST };
}

export type ApplicationDocumentsRoute = ReturnType<typeof applicationDocumentsRoute>;
