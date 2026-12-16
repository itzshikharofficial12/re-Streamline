import { toSafeUser, type UserRow } from '../../lib/user.js';
import type { PlatformReasonCategory, SuspensionInfo } from '@streamline/types';
import { getPlatformSettings, isSuspended } from '../../lib/platform.js';
import crypto from 'node:crypto';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  generateRefreshToken,
  hashRefreshToken
} from '@streamline/auth';
import { prisma } from '@streamline/database';
import type { SafeUser } from '@streamline/types';
import type { SignupInput, LoginInput } from '@streamline/validation';
import { config } from '../../config/env.js';

export interface AuthResult {
  user: SafeUser;
  accessToken: string;
  refreshToken: string;
}

/** Device details stored with a sign-in session (shown in Settings → Security). */
export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export class AuthenticationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    /** HTTP status override (defaults depend on the endpoint). */
    public readonly status?: number,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export class TokenReuseError extends AuthenticationError {
  constructor(public readonly familyId: string) {
    super(
      'TOKEN_REUSE_DETECTED',
      'Security warning: Refresh token reuse detected. All sessions in this family have been terminated.'
    );
    this.name = 'TokenReuseError';
  }
}

export class AuthService {
  /**
   * Register a new user and establish a session
   */
  async signup(input: SignupInput, meta: SessionMeta = {}): Promise<AuthResult> {
    // 1. Check for existing user with same email or username
    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email: input.email }, { username: input.username }]
      }
    });

    if (existing) {
      if (existing.email === input.email) {
        throw new AuthenticationError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw new AuthenticationError('USERNAME_TAKEN', 'This username is already taken');
    }

    // 2. Hash password using Argon2id
    const passwordHash = await hashPassword(input.password);

    // 3. Create user record
    // A pending staff invite for this email grants its role at signup.
    const invite = await prisma.staffInvite.findFirst({
      where: { email: { equals: input.email, mode: 'insensitive' } }
    });
    // Closed signups still let invited staff in.
    if (!invite && !(await getPlatformSettings()).signupsEnabled) {
      throw new AuthenticationError(
        'SIGNUPS_DISABLED',
        'New sign-ups are paused right now. Please try again later.',
        403
      );
    }
    const user = await prisma.user.create({
      data: {
        email: input.email,
        username: input.username,
        passwordHash,
        ...(input.acceptTerms ? { termsAcceptedAt: new Date() } : {}),
        ...(invite ? { role: invite.role } : {})
      }
    });
    if (invite)
      await prisma.staffInvite.delete({ where: { id: invite.id } }).catch(() => undefined);

    // 4. Generate tokens and session
    return this.createSession(user, meta);
  }

  /**
   * Authenticate an existing user with email and password
   */
  async login(input: LoginInput, meta: SessionMeta = {}): Promise<AuthResult> {
    const user = await prisma.user.findUnique({
      where: { email: input.email }
    });

    // Use generic error message to prevent user enumeration
    if (!user) {
      throw new AuthenticationError('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const isValid = await verifyPassword(user.passwordHash, input.password);
    if (!isValid) {
      throw new AuthenticationError('INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (isSuspended(user)) {
      throw new AuthenticationError(
        'ACCOUNT_SUSPENDED',
        'This account has been suspended',
        403,
        await this.suspensionDetails(user)
      );
    }
    if (user.suspendedAt) {
      // A temporary suspension that has run out: clear it on the next sign-in.
      await prisma.user.update({
        where: { id: user.id },
        data: {
          suspendedAt: null,
          suspendedUntil: null,
          suspensionCategory: null,
          suspensionReason: null,
          suspendedById: null
        }
      });
    }

    return this.createSession(user, meta);
  }

  /** Statement of reasons for a suspended account (only after the password is verified). */
  private async suspensionDetails(user: {
    id: string;
    suspendedAt: Date | null;
    suspendedUntil: Date | null;
    suspensionCategory: string | null;
    suspensionReason: string | null;
  }): Promise<SuspensionInfo> {
    const appeal = user.suspendedAt
      ? await prisma.accountAppeal.findFirst({
          where: { userId: user.id, createdAt: { gte: user.suspendedAt } },
          orderBy: { createdAt: 'desc' }
        })
      : null;
    return {
      category: (user.suspensionCategory as PlatformReasonCategory | null) ?? null,
      reason: user.suspensionReason,
      since: user.suspendedAt?.toISOString() ?? null,
      until: user.suspendedUntil?.toISOString() ?? null,
      appeal: appeal
        ? {
            status: appeal.status,
            createdAt: appeal.createdAt.toISOString(),
            resolution: appeal.resolution
          }
        : null
    };
  }

  private async suspendedUser(email: string, password: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(user.passwordHash, password))) {
      throw new AuthenticationError('INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (!isSuspended(user)) {
      throw new AuthenticationError('NOT_SUSPENDED', 'This account is not suspended', 400);
    }
    return user;
  }

  /** A suspended user checks why (credentials required, so nothing leaks to others). */
  async suspension(email: string, password: string): Promise<SuspensionInfo> {
    return this.suspensionDetails(await this.suspendedUser(email, password));
  }

  /** A suspended user asks staff to review the suspension. One open appeal at a time. */
  async appealSuspension(
    email: string,
    password: string,
    message: string
  ): Promise<SuspensionInfo> {
    const user = await this.suspendedUser(email, password);
    const pending = await prisma.accountAppeal.findFirst({
      where: { userId: user.id, status: 'PENDING' }
    });
    if (pending) {
      throw new AuthenticationError(
        'APPEAL_PENDING',
        'Your appeal is already waiting for review',
        409
      );
    }
    const denied = await prisma.accountAppeal.findFirst({
      where: { userId: user.id, status: 'DENIED', createdAt: { gte: user.suspendedAt! } }
    });
    if (denied) {
      throw new AuthenticationError(
        'APPEAL_USED',
        'This suspension was already reviewed. Contact us at the address in our Terms if you still disagree.',
        409
      );
    }
    await prisma.accountAppeal.create({ data: { userId: user.id, message } });
    return this.suspensionDetails(user);
  }

  /**
   * Rotate refresh token atomically with token-family reuse detection
   */
  async refresh(rawRefreshToken: string): Promise<AuthResult> {
    const incomingHash = hashRefreshToken(rawRefreshToken);
    const now = new Date();

    try {
      return await prisma.$transaction(async (tx) => {
        // 1. Look up session by hashed token
        const session = await tx.refreshSession.findUnique({
          where: { hashedToken: incomingHash },
          include: { user: true }
        });

        if (!session) {
          throw new AuthenticationError('INVALID_REFRESH_TOKEN', 'Invalid refresh token');
        }

        // 2. Check for token reuse: if revokedAt is already set, this token was already rotated!
        if (session.revokedAt !== null) {
          throw new TokenReuseError(session.familyId);
        }

        // 3. Check expiration
        if (session.expiresAt < now) {
          await tx.refreshSession.update({
            where: { id: session.id },
            data: { revokedAt: now }
          });
          throw new AuthenticationError('TOKEN_EXPIRED', 'Refresh token has expired');
        }

        // 4. Token is active and valid: rotate it atomically
        const newRawRefreshToken = generateRefreshToken();
        const newHashedToken = hashRefreshToken(newRawRefreshToken);

        const expiresDays = config.refreshToken.expiresDays;
        const newExpiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000);

        // Invalidate current token and link to replacement
        await tx.refreshSession.update({
          where: { id: session.id },
          data: {
            revokedAt: now,
            lastUsedAt: now,
            replacedBy: newHashedToken
          }
        });

        // Create new session in the same family
        await tx.refreshSession.create({
          data: {
            userId: session.userId,
            hashedToken: newHashedToken,
            familyId: session.familyId,
            expiresAt: newExpiresAt,
            userAgent: session.userAgent,
            ip: session.ip,
            lastUsedAt: now
          }
        });

        // Generate new short-lived JWT access token
        const accessToken = await signAccessToken(
          {
            userId: session.user.id,
            email: session.user.email,
            username: session.user.username,
            sessionId: session.familyId
          },
          config.jwt
        );

        return {
          user: toSafeUser(session.user),
          accessToken,
          refreshToken: newRawRefreshToken
        };
      });
    } catch (err: unknown) {
      if (err instanceof TokenReuseError) {
        await prisma.refreshSession.updateMany({
          where: { familyId: err.familyId, revokedAt: null },
          data: { revokedAt: new Date() }
        });
      }
      throw err;
    }
  }

  /**
   * Invalidate a refresh token session
   */
  async logout(rawRefreshToken?: string): Promise<void> {
    if (!rawRefreshToken) return;

    try {
      const hashedToken = hashRefreshToken(rawRefreshToken);
      await prisma.refreshSession.updateMany({
        where: { hashedToken, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    } catch {
      // Behave safely if token does not exist
    }
  }

  /**
   * Private helper to issue tokens and save a new refresh session
   */
  async createSession(user: UserRow, meta: SessionMeta = {}): Promise<AuthResult> {
    const rawRefreshToken = generateRefreshToken();
    const hashedToken = hashRefreshToken(rawRefreshToken);
    const familyId = crypto.randomUUID();

    const expiresDays = config.refreshToken.expiresDays;
    const expiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000);

    // Save hashed refresh token in database
    await prisma.refreshSession.create({
      data: {
        userId: user.id,
        hashedToken,
        familyId,
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 400) ?? null,
        ip: meta.ip ?? null
      }
    });

    // Issue JWT access token
    const accessToken = await signAccessToken(
      {
        userId: user.id,
        email: user.email,
        username: user.username,
        sessionId: familyId
      },
      config.jwt
    );

    return {
      user: toSafeUser(user),
      accessToken,
      refreshToken: rawRefreshToken
    };
  }
}

export const authService = new AuthService();
