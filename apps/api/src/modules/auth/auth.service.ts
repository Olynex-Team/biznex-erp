import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DeviceType, SaasPlanCode, SubscriptionStatus } from '@biznex/database';
import { SAAS_PLANS } from '@biznex/shared';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CredentialVaultService } from '../../common/crypto/credential-vault.service';
import { AuditService } from '../../common/audit/audit.service';
import { LoginDto, SignupTenantDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly vault: CredentialVaultService,
    private readonly audit: AuditService,
  ) {}

  async login(
    dto: LoginDto,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.client.user.findUnique({
      where: { email },
      include: {
        organization: true,
        memberships: {
          where: { isActive: true },
          include: {
            business: {
              select: {
                id: true,
                name: true,
                slug: true,
                invoicePrefix: true,
                templateKey: true,
                featureFlags: true,
                isActive: true,
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (user.totpEnabled && user.totpSecretEncrypted) {
      if (!dto.totpCode) {
        return {
          requiresTwoFactor: true,
          message: 'Please enter your 6-digit authenticator code.',
        };
      }
      const parsed = JSON.parse(user.totpSecretEncrypted) as {
        ciphertext: string;
        iv: string;
        authTag: string;
      };
      const secret = this.vault.decryptString(parsed);
      const validTotp = this.vault.verifyTotpCode(secret, dto.totpCode);
      if (!validTotp) {
        throw new UnauthorizedException('Invalid 2FA authenticator code.');
      }
    }

    const tokens = await this.issueSessionTokens(user, {
      deviceType: (dto.deviceType as DeviceType) || DeviceType.WEB,
      deviceName: dto.deviceName,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const businesses = await this.getAccessibleBusinesses(
      user.organizationId,
      user.id,
      user.isSuperAdmin,
    );

    return {
      requiresTwoFactor: false,
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        isSuperAdmin: user.isSuperAdmin,
        totpEnabled: user.totpEnabled,
        organization: {
          id: user.organization.id,
          name: user.organization.name,
          slug: user.organization.slug,
        },
        businesses,
      },
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const tokenHash = this.vault.sha256(rawRefreshToken);
    const existing = await this.prisma.client.refreshSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !existing ||
      existing.revokedAt ||
      existing.expiresAt < new Date() ||
      !existing.user.isActive
    ) {
      throw new UnauthorizedException('Refresh session expired or revoked.');
    }

    // Rotate refresh token: revoke old token immediately
    await this.prisma.client.refreshSession.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSessionTokens(existing.user, {
      deviceType: existing.deviceType,
      deviceName: existing.deviceName ?? undefined,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async logout(rawRefreshToken: string) {
    const tokenHash = this.vault.sha256(rawRefreshToken);
    await this.prisma.client.refreshSession.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  async me(userId: string) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      include: { organization: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Session user not found.');
    }

    const businesses = await this.getAccessibleBusinesses(
      user.organizationId,
      user.id,
      user.isSuperAdmin,
    );

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      isSuperAdmin: user.isSuperAdmin,
      totpEnabled: user.totpEnabled,
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        slug: user.organization.slug,
        currency: user.organization.currency,
        timezone: user.organization.timezone,
      },
      businesses,
    };
  }

  async setupTotp(userId: string) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
    });
    if (!user) throw new UnauthorizedException();

    const secret = this.vault.generateTotpSecret();
    const encrypted = this.vault.encryptString(secret);
    await this.prisma.client.user.update({
      where: { id: userId },
      data: {
        totpSecretEncrypted: JSON.stringify(encrypted),
        totpEnabled: false,
      },
    });

    const issuer = encodeURIComponent(
      this.configService.get<string>('TOTP_ISSUER') || 'Biznex ERP',
    );
    const label = encodeURIComponent(`${issuer}:${user.email}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;

    return { secret, otpauthUrl };
  }

  async enableTotp(userId: string, code: string) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
    });
    if (!user || !user.totpSecretEncrypted) {
      throw new BadRequestException('Please initiate 2FA setup first.');
    }

    const blob = JSON.parse(user.totpSecretEncrypted) as {
      ciphertext: string;
      iv: string;
      authTag: string;
    };
    const secret = this.vault.decryptString(blob);
    if (!this.vault.verifyTotpCode(secret, code)) {
      throw new BadRequestException('Invalid 6-digit verification code.');
    }

    await this.prisma.client.user.update({
      where: { id: userId },
      data: { totpEnabled: true },
    });

    return { totpEnabled: true };
  }

  /**
   * Phase 4: Self-Serve SaaS Tenant Organization Onboarding (14-day Free Trial).
   * Atomically creates isolated Organization + Super Admin User + SaasSubscription.
   */
  async signupTenant(
    dto: SignupTenantDto,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const email = dto.email.trim().toLowerCase();
    const slug = dto.organizationSlug.trim().toLowerCase();

    const [existingUser, existingOrg] = await Promise.all([
      this.prisma.client.user.findUnique({ where: { email }, select: { id: true } }),
      this.prisma.client.organization.findUnique({ where: { slug }, select: { id: true } }),
    ]);
    if (existingUser) {
      throw new ConflictException('An account with this email already exists.');
    }
    if (existingOrg) {
      throw new ConflictException(`Organization slug "${slug}" is already taken.`);
    }

    const chosenCode = (dto.planCode || 'GROWTH') as keyof typeof SAAS_PLANS;
    const plan = SAAS_PLANS[chosenCode];
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const { org, user } = await this.prisma.client.$transaction(async (tx) => {
      const createdOrg = await tx.organization.create({
        data: {
          name: dto.organizationName.trim(),
          slug,
          planTier: plan.code,
          currency: 'BDT',
          timezone: 'Asia/Dhaka',
        },
      });

      const createdUser = await tx.user.create({
        data: {
          organizationId: createdOrg.id,
          email,
          fullName: dto.fullName.trim(),
          phone: dto.phone?.trim() || null,
          passwordHash,
          isSuperAdmin: true,
        },
      });

      await tx.saasSubscription.create({
        data: {
          organizationId: createdOrg.id,
          planCode: plan.code as SaasPlanCode,
          status: SubscriptionStatus.TRIALING,
          monthlyPricePoisha: plan.monthlyPricePoisha,
          maxBusinesses: plan.maxBusinesses,
          maxMonthlyOrders: plan.maxMonthlyOrders,
          maxStaffUsers: plan.maxStaffUsers,
          allowManufacturing: plan.allowManufacturing,
          allowB2bDealers: plan.allowB2bDealers,
          allowLandedCost: plan.allowLandedCost,
          trialEndsAt,
          currentPeriodStart: now,
          currentPeriodEnd: trialEndsAt,
        },
      });

      return { org: createdOrg, user: createdUser };
    });

    const tokens = await this.issueSessionTokens(user, {
      deviceType: DeviceType.WEB,
      deviceName: 'SaaS Self-Serve Onboarding',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.audit.log({
      organizationId: org.id,
      actorUserId: user.id,
      action: 'SAAS_TENANT_ONBOARDED',
      entityType: 'Organization',
      entityId: org.id,
      after: { slug: org.slug, planCode: plan.code, trialEndsAt },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      ...tokens,
      trialEndsAt,
      planCode: plan.code,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        isSuperAdmin: true,
        totpEnabled: false,
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          currency: org.currency,
          timezone: org.timezone,
        },
        businesses: [],
      },
    };
  }

  /**
   * Lists active Web, Android & iOS refresh sessions for the authenticated user.
   */
  async listActiveSessions(userId: string) {
    return this.prisma.client.refreshSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        deviceType: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    const session = await this.prisma.client.refreshSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null },
    });
    if (!session) throw new NotFoundException('Active session not found.');

    await this.prisma.client.refreshSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return { revoked: true, sessionId: session.id };
  }

  private async issueSessionTokens(
    user: { id: string; organizationId: string; email: string; isSuperAdmin: boolean },
    meta: {
      deviceType: DeviceType;
      deviceName?: string;
      ipAddress?: string;
      userAgent?: string;
    },
  ) {
    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        orgId: user.organizationId,
        email: user.email,
        isSuperAdmin: user.isSuperAdmin,
      },
      {
        secret:
          this.configService.get<string>('JWT_ACCESS_SECRET') ||
          process.env.JWT_ACCESS_SECRET ||
          'dev-only-change-jwt-access-secret',
        expiresIn: '15m',
      },
    );

    const refreshToken = randomBytes(48).toString('base64url');
    const ttlDays = Number(
      this.configService.get<string>('JWT_REFRESH_TTL_DAYS') || 30,
    );
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.prisma.client.refreshSession.create({
      data: {
        userId: user.id,
        tokenHash: this.vault.sha256(refreshToken),
        deviceType: meta.deviceType,
        deviceName: meta.deviceName ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresInSeconds: 900,
    };
  }

  private async getAccessibleBusinesses(
    organizationId: string,
    userId: string,
    isSuperAdmin: boolean,
  ) {
    if (isSuperAdmin) {
      const all = await this.prisma.client.business.findMany({
        where: { organizationId, isActive: true },
        orderBy: { createdAt: 'asc' },
      });
      return all.map((b) => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        invoicePrefix: b.invoicePrefix,
        templateKey: b.templateKey,
        featureFlags: b.featureFlags,
        role: 'SUPER_ADMIN',
      }));
    }

    const memberships = await this.prisma.client.businessMembership.findMany({
      where: { organizationId, userId, isActive: true },
      include: { business: true },
      orderBy: { createdAt: 'asc' },
    });

    return memberships
      .filter((m) => m.business.isActive)
      .map((m) => ({
        id: m.business.id,
        name: m.business.name,
        slug: m.business.slug,
        invoicePrefix: m.business.invoicePrefix,
        templateKey: m.business.templateKey,
        featureFlags: m.business.featureFlags,
        role: m.role,
      }));
  }
}
