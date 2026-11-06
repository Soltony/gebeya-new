/* Moved from gebeya/src/app/api/users/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts),
   except that deleting an account marks it deleted (as the Users page, which replaced
   the Access Control screen, does) and deleted accounts and roles are left out. The
   Branch page manages its merchant users through this route; changes made with the branch
   permission alone apply to those accounts only (the original accepted any account id). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import bcrypt from 'bcryptjs';
import { z, ZodError } from 'zod';
import {
  loginSchema,
  passwordSchema,
  phoneNumberSchema,
} from '#modules/gebeya-core/infrastructure/validators.js';
import {
  validationErrorResponse,
  handleApiError,
} from '#modules/gebeya-core/infrastructure/route-errors.js';
import {
  isBlocked,
  recordFailedAttempt,
  resetAttempts,
  getRemainingAttempts,
  getBackoffSeconds,
  getLockRemainingMs,
} from '#modules/gebeya-core/infrastructure/rate-limiter.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { callerHoldsRole, isMerchantPortal, isSuperAdminCaller } from './assignable-roles.js';

/**
 * The account fields an update may change. Everything else (role, provider,
 * merchant, password) has its own checks below; nothing else is writable, so
 * a request cannot set `roleId`, `branchId`, `deletedAt` and the like directly.
 */
const userUpdateSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').optional(),
  email: z.string().trim().email('Invalid email address').optional(),
  phoneNumber: phoneNumberSchema.optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
});

const userSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  email: z.string().email('Invalid email address'),
  phoneNumber: phoneNumberSchema,
  // password is validated with the stronger shared login schema below
  password: z.string().optional(),
  role: z.string(), // Role name, will be connected by ID
  providerId: z.string().nullable().optional(),
  merchantId: z.string().nullable().optional(),
  status: z.enum(['Active', 'Inactive']),
});

/** /api/users — staff accounts (provider / branch scoped; credentials by SMS; resend and reset). */
export function usersRoute(deps: ScriptDeps) {
  const {
    prisma,
    createAuditLog,
    console,
    sendSms,
    env,
    getUserFromSession,
    revokeAllUserSessions,
  } = deps;

  /**
   * Who may change an account here (the original checked the provider only): a Super
   * Admin's account only a Super Admin; with the Access Control flag, only accounts
   * whose role carries no permission the caller lacks (no taking over a more powerful
   * account by resetting its password or phone); with the branch permission alone,
   * only the merchant users of their branch, the accounts the Branch page lists.
   */
  async function manageDenied(
    user: { role?: string | null; branchId?: string | null; permissions?: any },
    target: {
      merchantId: string | null;
      role: { name: string; permissions: string | null } | null;
    },
    action: 'update' | 'delete',
  ) {
    if (target.role?.name === 'Super Admin' && !isSuperAdminCaller(user)) {
      return NextResponse.json(
        { error: 'Only a Super Admin can manage a Super Admin account.' },
        { status: 403 },
      );
    }
    if (isSuperAdminCaller(user)) return null;
    if (user.permissions?.['access-control']?.[action]) {
      return target.role && !callerHoldsRole(user, target.role)
        ? NextResponse.json(
            { error: 'You cannot manage an account with permissions you do not hold.' },
            { status: 403 },
          )
        : null;
    }
    const ownBranchMerchant =
      user.branchId && target.merchantId && target.role && isMerchantPortal(target.role)
        ? await prisma.merchant.findFirst({
            where: { id: target.merchantId, branchId: user.branchId },
            select: { id: true },
          })
        : null;
    return ownBranchMerchant
      ? null
      : NextResponse.json(
          { error: 'You do not have permission to manage this user.' },
          { status: 403 },
        );
  }

  async function GET() {
    const user = await getUserFromSession();
    const hasAccessControl = !!user?.permissions?.['access-control']?.read;
    const hasBranchPerm = !!user?.permissions?.['branch']?.read;
    if (!user || !(hasAccessControl || hasBranchPerm)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      // Horizontal access control: non-super-admins can only see users of their own provider or unassigned users
      const whereClause: any = { deletedAt: null };
      if (!hasAccessControl && !user.branchId) {
        // The branch permission without a branch covers no merchant's users (it
        // used to fall through to every account).
        return NextResponse.json([]);
      }
      if (user.branchId && !hasAccessControl) {
        // Branch users can only see merchant-role users tied to merchants of their branch
        const branchMerchants = await prisma.merchant.findMany({
          where: { branchId: user.branchId },
          select: { id: true },
        });
        const merchantIds = branchMerchants.map((m) => m.id);
        whereClause.merchantId = { in: merchantIds };
      } else if (user.role !== 'Super Admin' && user.loanProviderId) {
        whereClause.OR = [{ loanProviderId: user.loanProviderId }, { loanProviderId: null }];
      }

      const users = await prisma.user.findMany({
        where: whereClause,
        include: {
          role: true,
          loanProvider: true,
          merchant: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      const formattedUsers = users.map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phoneNumber: user.phoneNumber,
        role: user.role.name,
        providerName: user.loanProvider?.name || 'N/A',
        providerId: user.loanProvider?.id,
        merchantId: user.merchantId,
        merchantName: user.merchant?.name || null,
        status: user.status,
      }));

      return NextResponse.json(formattedUsers);
    } catch (error) {
      console.error('Error fetching users:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      !(user.permissions?.['access-control']?.create || user.permissions?.['branch']?.create)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const ipAddress = req.ip || req.headers.get('x-forwarded-for') || 'N/A';
    const userAgent = req.headers.get('user-agent') || 'N/A';
    const ipAddressKey = req.ip || req.headers.get('x-forwarded-for') || 'unknown-ip';
    const rateKey = `createUser:${user.id}:${ipAddressKey}`;

    // Quick rate-limit check to avoid heavy processing when the caller is blocked
    if (isBlocked(rateKey)) {
      const lockMs = getLockRemainingMs(rateKey);
      const retryAfterSeconds = Math.ceil(lockMs / 1000) || 1;
      return NextResponse.json(
        { error: 'Too many attempts. Try again later.', retryAfter: retryAfterSeconds },
        { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
      );
    }
    try {
      const body = await req.json();
      const {
        password,
        role: roleName,
        providerId,
        merchantId,
        ...userData
      } = userSchema.parse(body);
      // Validate password with the stronger shared password rules (includes breach check)
      try {
        // Use the exported `passwordSchema` which includes the async HaveIBeenPwned check.
        // Wrap into an object so we can pass the same shape as before.
        const pwWrapper = z.object({ password: passwordSchema });
        await pwWrapper.parseAsync({ password });
      } catch (err) {
        if (err instanceof ZodError) {
          // record failed attempt and apply the same lockout/backoff behavior as login
          recordFailedAttempt(rateKey);
          if (isBlocked(rateKey)) {
            const lockMs = getLockRemainingMs(rateKey);
            const retryAfterSeconds = Math.ceil(lockMs / 1000) || 1;
            return NextResponse.json(
              { error: 'Too many attempts. Try again later.', retryAfter: retryAfterSeconds },
              { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
            );
          }
          const backoff = getBackoffSeconds(rateKey);
          if (backoff > 0) await new Promise((res) => setTimeout(res, backoff * 1000));
          const remaining = getRemainingAttempts(rateKey);
          // Return sanitized validation issues
          return NextResponse.json(
            {
              error: 'Invalid password.',
              retriesLeft: remaining,
              delaySeconds: backoff,
              issues: err.issues,
            },
            { status: 400 },
          );
        }
        // Unexpected error: log & return generic message
        return handleApiError(err, { operation: 'POST /api/users' });
      }

      const logDetails = { userEmail: userData.email, assignedRole: roleName };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_CREATE_INITIATED',
        entity: 'USER',
        details: logDetails,
        ipAddress,
        userAgent,
      });

      if (!password) {
        throw new Error('Password is required for new users.');
      }

      const role = await prisma.role.findFirst({ where: { name: roleName, deletedAt: null } });
      if (!role) {
        throw new Error('Invalid role selected.');
      }

      // Vertical Escalation Prevention
      if (!isSuperAdminCaller(user) && (role.name === 'Super Admin' || role.name === 'Admin')) {
        return NextResponse.json(
          { error: 'You cannot create a user with a higher-privileged role.' },
          { status: 403 },
        );
      }
      if (!isSuperAdminCaller(user)) {
        if (user.permissions?.['access-control']?.create) {
          // As on Roles & permissions and Users: only roles whose permissions you hold.
          if (!callerHoldsRole(user, role)) {
            return NextResponse.json(
              { error: 'You cannot create a user with a role whose permissions you do not hold.' },
              { status: 403 },
            );
          }
        } else if (!user.branchId || !merchantId || !isMerchantPortal(role)) {
          // The branch permission alone: merchant users of the branch's merchants only.
          return NextResponse.json(
            {
              error:
                'With the branch permission you can only create merchant users for merchants of your branch.',
            },
            { status: 403 },
          );
        }
      }
      // Horizontal Escalation Prevention
      if (user.role !== 'Super Admin' && providerId && providerId !== user.loanProviderId) {
        return NextResponse.json(
          { error: 'You can only create users for your own provider.' },
          { status: 403 },
        );
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const dataToCreate: any = {
        ...userData,
        password: hashedPassword,
        passwordChangeRequired: true, // Force password change on first login
        roleId: role.id,
      };

      // Only assign providerId if the creator is allowed to and the role requires it
      if (
        user.role === 'Super Admin' ||
        (user.loanProviderId && providerId === user.loanProviderId)
      ) {
        if (providerId) {
          dataToCreate.loanProviderId = providerId;
        }
      }

      // Assign merchantId if provided (for merchant-role users)
      if (merchantId) {
        dataToCreate.merchantId = merchantId;
      }

      // Branch-scoped users: ensure the merchant belongs to their branch
      if (user.branchId && merchantId) {
        const merchant = await prisma.merchant.findUnique({
          where: { id: merchantId },
          select: { branchId: true },
        });
        if (!merchant || merchant.branchId !== user.branchId) {
          return NextResponse.json(
            { error: 'You can only create users for merchants in your branch.' },
            { status: 403 },
          );
        }
      }

      const newUser = await prisma.user.create({
        data: dataToCreate,
      });

      // Successful creation: clear recorded failed attempts for this creator+ip
      try {
        resetAttempts(rateKey);
      } catch (e) {
        /* noop */
      }

      const successLogDetails = {
        createdUserId: newUser.id,
        createdUserEmail: newUser.email,
        assignedRole: roleName,
      };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_CREATE_SUCCESS',
        entity: 'USER',
        entityId: newUser.id,
        details: successLogDetails,
        ipAddress,
        userAgent,
      });

      // Send SMS with login credentials for merchant-role users
      if (roleName === 'Merchant' && password && userData.phoneNumber) {
        const appUrl =
          env.NEXT_PUBLIC_APP_URL ||
          env.CALLBACK_URL?.replace(/\/api\/.*$/, '') ||
          'https://nibteraloan.nibbank.com.et';
        const smsText = `Welcome to NIB BNPL. Your merchant account has been created.\nLogin: ${appUrl}/admin/login\nEmail: ${userData.email}\nPassword: ${password}\nPlease change your password on first login.`;
        sendSms(userData.phoneNumber, smsText).catch((err: any) => {
          console.error('[merchant-user] SMS send failed:', err);
        });
      }

      // Never return password hashes (or other auth secrets) in API responses.
      const createdUser = await prisma.user.findUnique({
        where: { id: newUser.id },
        include: { role: true, loanProvider: true },
      });

      if (!createdUser) {
        return NextResponse.json({ error: 'User not found.' }, { status: 404 });
      }

      return NextResponse.json(
        {
          id: createdUser.id,
          fullName: createdUser.fullName,
          email: createdUser.email,
          phoneNumber: createdUser.phoneNumber,
          role: createdUser.role.name,
          providerName: createdUser.loanProvider?.name || 'N/A',
          providerId: createdUser.loanProvider?.id,
          status: createdUser.status,
          passwordChangeRequired: createdUser.passwordChangeRequired,
        },
        { status: 201 },
      );
    } catch (error) {
      const errorMessage = error instanceof ZodError ? error.issues : (error as Error).message;
      const failureLogDetails = { error: errorMessage };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_CREATE_FAILED',
        entity: 'USER',
        details: failureLogDetails,
        ipAddress,
        userAgent,
      });
      console.error(
        JSON.stringify({ ...failureLogDetails, action: 'USER_CREATE_FAILED', actorId: user.id }),
      );
      if (error instanceof ZodError) {
        return NextResponse.json(
          { error: 'Invalid request', issues: error.issues },
          { status: 400 },
        );
      }
      // Specific P2002 (unique constraint) error handling
      if ((error as any)?.code === 'P2002') {
        const target = (error as any).meta?.target;
        if (Array.isArray(target) && target.includes('email')) {
          return NextResponse.json(
            { error: 'A user with this email already exists.' },
            { status: 409 },
          );
        }
        if (Array.isArray(target) && target.includes('phoneNumber')) {
          return NextResponse.json(
            { error: 'A user with this phone number already exists.' },
            { status: 409 },
          );
        }
        return NextResponse.json(
          { error: 'A user with these details already exists.' },
          { status: 409 },
        );
      }
      return handleApiError(error, { operation: 'POST /api/users' });
    }
  }

  async function PUT(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      !(user.permissions?.['access-control']?.update || user.permissions?.['branch']?.update)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const ipAddress = req.ip || req.headers.get('x-forwarded-for') || 'N/A';
    const userAgent = req.headers.get('user-agent') || 'N/A';
    try {
      const body = await req.json();
      const { id, role: roleName, providerId, merchantId, password } = body ?? {};

      if (!id) {
        throw new Error('User ID is required for an update.');
      }
      const fields = userUpdateSchema.safeParse({
        fullName: body.fullName,
        email: body.email,
        phoneNumber: body.phoneNumber,
        status: body.status,
      });
      if (!fields.success) {
        return NextResponse.json(
          { error: 'Invalid request', issues: fields.error.issues },
          { status: 400 },
        );
      }
      const userData: Record<string, unknown> = Object.fromEntries(
        Object.entries(fields.data).filter(([, value]) => value !== undefined),
      );

      const existingUser = await prisma.user.findUnique({
        where: { id },
        select: {
          roleId: true,
          status: true,
          deletedAt: true,
          merchantId: true,
          role: { select: { name: true, permissions: true } },
        },
      });
      if (!existingUser || existingUser.deletedAt) {
        return NextResponse.json({ error: 'User not found.' }, { status: 404 });
      }
      const editDenied = await manageDenied(user, existingUser, 'update');
      if (editDenied) return editDenied;

      // Horizontal access control: non-super-admins can only edit users in their own provider or unassigned users
      if (user.role !== 'Super Admin' && user.loanProviderId) {
        const userToEdit = await prisma.user.findUnique({ where: { id } });
        if (
          userToEdit &&
          userToEdit.loanProviderId &&
          userToEdit.loanProviderId !== user.loanProviderId
        ) {
          return NextResponse.json(
            { error: 'You do not have permission to edit this user.' },
            { status: 403 },
          );
        }
      }

      const logDetails = { updatedUserId: id, updatedFields: Object.keys(userData) };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_UPDATE_INITIATED',
        entity: 'USER',
        entityId: id,
        details: logDetails,
        ipAddress,
        userAgent,
      });

      let dataToUpdate: any = { ...userData };

      const passwordWasReset = !!password;
      let roleChanged = false;
      const statusChanged =
        typeof userData?.status === 'string' && userData.status !== existingUser.status;

      if (roleName) {
        const role = await prisma.role.findFirst({ where: { name: roleName, deletedAt: null } });
        if (!role) {
          throw new Error('Invalid role selected.');
        }

        // Vertical Escalation Prevention
        if (!isSuperAdminCaller(user) && (role.name === 'Super Admin' || role.name === 'Admin')) {
          return NextResponse.json(
            { error: 'You cannot assign a higher-privileged role.' },
            { status: 403 },
          );
        }
        const assignable =
          isSuperAdminCaller(user) ||
          (user.permissions?.['access-control']?.update
            ? callerHoldsRole(user, role)
            : isMerchantPortal(role));
        if (!assignable) {
          return NextResponse.json(
            { error: 'You cannot assign a role whose permissions you do not hold.' },
            { status: 403 },
          );
        }

        dataToUpdate.roleId = role.id;
        roleChanged = role.id !== existingUser.roleId;
      }

      if (password) {
        try {
          const pwWrapper = z.object({ password: passwordSchema });
          await pwWrapper.parseAsync({ password });
        } catch (err) {
          if (err instanceof ZodError) {
            return NextResponse.json(
              { error: 'Invalid password', issues: err.issues },
              { status: 400 },
            );
          }
          throw err;
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        dataToUpdate.password = hashedPassword;
        dataToUpdate.passwordChangeRequired = true; // Force user to change password on next login
      }

      // Handle providerId relationship
      if (user.role === 'Super Admin') {
        if (providerId === null) {
          dataToUpdate.loanProviderId = null;
        } else if (providerId) {
          dataToUpdate.loanProviderId = providerId;
        }
      } else if (user.loanProviderId) {
        // Non-super-admins can only assign users to their own provider
        if (providerId && providerId !== user.loanProviderId) {
          return NextResponse.json(
            { error: 'You can only assign users to your own provider.' },
            { status: 403 },
          );
        }
        dataToUpdate.loanProviderId = providerId;
      }

      // Handle merchantId relationship
      if (merchantId !== undefined) {
        if (!isSuperAdminCaller(user)) {
          const branchOnly = !user.permissions?.['access-control']?.update;
          if (branchOnly && !merchantId) {
            // Unlinked, a merchant role would cover every merchant.
            return NextResponse.json(
              { error: 'A merchant user must stay linked to a merchant of your branch.' },
              { status: 403 },
            );
          }
          if (merchantId && (branchOnly || user.branchId)) {
            const ownBranch = user.branchId
              ? await prisma.merchant.findFirst({
                  where: { id: merchantId, branchId: user.branchId },
                  select: { id: true },
                })
              : null;
            if (!ownBranch) {
              return NextResponse.json(
                { error: 'You can only assign users to merchants in your branch.' },
                { status: 403 },
              );
            }
          }
        }
        dataToUpdate.merchantId = merchantId || null;
      }

      const updatedUser = await prisma.user.update({
        where: { id },
        data: dataToUpdate,
      });

      // Privilege/session lifecycle control:
      // - role changes => revoke sessions (permissions may change)
      // - account deactivation => revoke sessions
      // - password reset / forced password change => revoke sessions
      if (
        roleChanged ||
        statusChanged ||
        passwordWasReset ||
        dataToUpdate.passwordChangeRequired === true
      ) {
        try {
          await revokeAllUserSessions(id);
        } catch (e) {
          console.error('Failed to revoke user sessions after privilege change:', e);
        }
      }

      const successLogDetails = { updatedUserId: id, updatedFields: Object.keys(dataToUpdate) };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_UPDATE_SUCCESS',
        entity: 'USER',
        entityId: id,
        details: successLogDetails,
        ipAddress,
        userAgent,
      });

      // Never return password hashes (or other auth secrets) in API responses.
      const updatedUserFull = await prisma.user.findUnique({
        where: { id: updatedUser.id },
        include: { role: true, loanProvider: true },
      });

      if (!updatedUserFull) {
        return NextResponse.json({ error: 'User not found.' }, { status: 404 });
      }

      return NextResponse.json({
        id: updatedUserFull.id,
        fullName: updatedUserFull.fullName,
        email: updatedUserFull.email,
        phoneNumber: updatedUserFull.phoneNumber,
        role: updatedUserFull.role.name,
        providerName: updatedUserFull.loanProvider?.name || 'N/A',
        providerId: updatedUserFull.loanProvider?.id,
        status: updatedUserFull.status,
        passwordChangeRequired: updatedUserFull.passwordChangeRequired,
      });
    } catch (error) {
      const errorMessage = (error as Error).message;
      const failureLogDetails = { error: errorMessage };
      await createAuditLog({
        actorId: user.id,
        action: 'USER_UPDATE_FAILED',
        entity: 'USER',
        details: failureLogDetails,
        ipAddress,
        userAgent,
      });
      console.error(
        JSON.stringify({ ...failureLogDetails, action: 'USER_UPDATE_FAILED', actorId: user.id }),
      );
      return handleApiError(error, { operation: 'PUT /api/users', info: {} });
    }
  }

  // ── PATCH: Resend SMS or Reset Password ────────────────────────────────────
  async function PATCH(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      !(user.permissions?.['access-control']?.update || user.permissions?.['branch']?.update)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const ipAddress = req.ip || req.headers.get('x-forwarded-for') || 'N/A';
    const userAgent = req.headers.get('user-agent') || 'N/A';

    try {
      const { id, action } = await req.json();
      if (!id || !action) {
        return NextResponse.json({ error: 'Missing id or action' }, { status: 400 });
      }

      const targetUser = await prisma.user.findUnique({
        where: { id },
        include: { role: true },
      });
      if (!targetUser || targetUser.deletedAt) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }
      const manageRefused = await manageDenied(user, targetUser, 'update');
      if (manageRefused) return manageRefused;

      // Horizontal access control
      if (user.role !== 'Super Admin' && user.loanProviderId) {
        if (targetUser.loanProviderId && targetUser.loanProviderId !== user.loanProviderId) {
          return NextResponse.json(
            { error: 'You do not have permission to manage this user.' },
            { status: 403 },
          );
        }
      }

      const appUrl =
        env.NEXT_PUBLIC_APP_URL ||
        env.CALLBACK_URL?.replace(/\/api\/.*$/, '') ||
        'https://nibteraloan.nibbank.com.et';

      if (action === 'resend-sms') {
        if (!targetUser.phoneNumber) {
          return NextResponse.json({ error: 'User has no phone number' }, { status: 400 });
        }

        const smsText = `NIB BNPL: Your account credentials.\nLogin: ${appUrl}/admin/login\nEmail: ${targetUser.email}\nPlease use your existing password or contact admin if you forgot it.`;
        await sendSms(targetUser.phoneNumber, smsText);

        await createAuditLog({
          actorId: user.id,
          action: 'USER_SMS_RESENT',
          entity: 'USER',
          entityId: targetUser.id,
          details: { targetEmail: targetUser.email },
          ipAddress,
          userAgent,
        });

        return NextResponse.json({ message: 'SMS sent successfully' });
      }

      if (action === 'reset-password') {
        const newPassword =
          Math.random().toString(36).slice(2) +
          Math.random().toString(36).toUpperCase().slice(2) +
          '!1';
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await prisma.user.update({
          where: { id },
          data: { password: hashedPassword, passwordChangeRequired: true },
        });

        // Revoke existing sessions
        try {
          await revokeAllUserSessions(id);
        } catch {
          /* ignore */
        }

        if (targetUser.phoneNumber) {
          const smsText = `NIB BNPL: Your password has been reset.\nLogin: ${appUrl}/admin/login\nEmail: ${targetUser.email}\nNew Password: ${newPassword}\nPlease change your password on first login.`;
          await sendSms(targetUser.phoneNumber, smsText);
        }

        await createAuditLog({
          actorId: user.id,
          action: 'USER_PASSWORD_RESET',
          entity: 'USER',
          entityId: targetUser.id,
          details: { targetEmail: targetUser.email },
          ipAddress,
          userAgent,
        });

        return NextResponse.json({ message: 'Password reset and SMS sent' });
      }

      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    } catch (error) {
      return handleApiError(error, { operation: 'PATCH /api/users' });
    }
  }

  async function DELETE(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      !(user.permissions?.['access-control']?.delete || user.permissions?.['branch']?.delete)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const ipAddress = req.ip || req.headers.get('x-forwarded-for') || 'N/A';
    const userAgent = req.headers.get('user-agent') || 'N/A';
    try {
      const body = await req.json();
      const { id } = body;
      if (!id) return NextResponse.json({ error: 'User ID is required' }, { status: 400 });

      const existingUser = await prisma.user.findUnique({ where: { id }, include: { role: true } });
      if (!existingUser || existingUser.deletedAt)
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      const deleteDenied = await manageDenied(user, existingUser, 'delete');
      if (deleteDenied) return deleteDenied;

      // Prevent deleting Super Admin users by non-super-admins
      if (existingUser.role.name === 'Super Admin' && user.role !== 'Super Admin') {
        return NextResponse.json(
          { error: 'You cannot delete a Super Admin user.' },
          { status: 403 },
        );
      }

      // Horizontal access control
      if (user.role !== 'Super Admin' && user.loanProviderId) {
        if (existingUser.loanProviderId && existingUser.loanProviderId !== user.loanProviderId) {
          return NextResponse.json(
            { error: 'You do not have permission to delete this user.' },
            { status: 403 },
          );
        }
      }

      // Revoke sessions before deleting
      try {
        await revokeAllUserSessions(id);
      } catch {
        /* ignore */
      }

      // Marked deleted (restorable on the Users page), not removed.
      await prisma.user.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, version: { increment: 1 } },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'USER_DELETE_SUCCESS',
        entity: 'USER',
        entityId: id,
        details: JSON.stringify({ deletedUserEmail: existingUser.email }),
        ipAddress,
        userAgent,
      });

      return NextResponse.json({ message: 'User deleted successfully' });
    } catch (error) {
      const errorMessage = (error as Error).message;
      await createAuditLog({
        actorId: user.id,
        action: 'USER_DELETE_FAILED',
        entity: 'USER',
        details: { error: errorMessage },
        ipAddress,
        userAgent,
      });
      console.error('Error deleting user:', error);
      return handleApiError(error, { operation: 'DELETE /api/users' });
    }
  }

  return { GET, POST, PUT, PATCH, DELETE };
}

export type UsersRoute = ReturnType<typeof usersRoute>;
