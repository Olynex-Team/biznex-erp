import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FraudSeverity } from '@biznex/database';
import { normalizeBdPhone } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateFraudBlacklistDto } from './fraud.dto';

@Injectable()
export class FraudService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Mother Dashboard Master Fraud Blacklist:
   * Shows ALL fraud records reported across every business + global Mother blocks.
   */
  async listMaster(user: AuthenticatedUser, search?: string) {
    const cleanPhone = search ? normalizeBdPhone(search) : null;
    return this.prisma.client.fraudBlacklistEntry.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        ...(search
          ? {
              OR: [
                { normalizedPhone: { contains: cleanPhone || search } },
                { customerName: { contains: search, mode: 'insensitive' } },
                { reason: { contains: search, mode: 'insensitive' } },
                { ipAddress: { contains: search } },
              ],
            }
          : {}),
      },
      include: {
        business: { select: { id: true, name: true, slug: true, invoicePrefix: true } },
        reportedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /**
   * Business-scoped Blacklist:
   * Returns entries created specifically for this business PLUS Mother Global blocks (businessId: null).
   */
  async listForBusiness(user: AuthenticatedUser, businessId: string) {
    return this.prisma.client.fraudBlacklistEntry.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        OR: [{ businessId }, { businessId: null }],
      },
      include: {
        business: { select: { id: true, name: true, slug: true } },
        reportedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async addEntry(user: AuthenticatedUser, dto: CreateFraudBlacklistDto) {
    const normalizedPhone = normalizeBdPhone(dto.phone);
    if (!normalizedPhone) {
      throw new BadRequestException(
        `Invalid Bangladesh phone number: "${dto.phone}". Expected 11-digit 01XXXXXXXXX format.`,
      );
    }

    if (!dto.businessId && !user.isSuperAdmin) {
      throw new ForbiddenException(
        'Only Super Admin can create Mother/Global blacklist entries without a businessId.',
      );
    }

    const created = await this.prisma.client.fraudBlacklistEntry.create({
      data: {
        organizationId: user.organizationId,
        businessId: dto.businessId ?? null,
        normalizedPhone,
        ipAddress: dto.ipAddress?.trim() || null,
        customerName: dto.customerName?.trim() || null,
        reason: dto.reason.trim(),
        severity: (dto.severity as FraudSeverity) || FraudSeverity.BLOCKED,
        reportedById: user.id,
      },
      include: {
        business: { select: { id: true, name: true, slug: true } },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId: dto.businessId ?? null,
      actorUserId: user.id,
      action: 'FRAUD_BLACKLIST_ADDED',
      entityType: 'FraudBlacklistEntry',
      entityId: created.id,
      after: {
        normalizedPhone,
        severity: created.severity,
        scope: dto.businessId ? 'BUSINESS' : 'MOTHER_GLOBAL',
      },
    });

    return created;
  }

  async checkPhone(
    user: AuthenticatedUser,
    rawPhone: string,
    businessId?: string,
  ) {
    const normalizedPhone = normalizeBdPhone(rawPhone);
    if (!normalizedPhone) {
      throw new BadRequestException('Invalid Bangladesh phone number.');
    }

    const matches = await this.prisma.client.fraudBlacklistEntry.findMany({
      where: {
        organizationId: user.organizationId,
        normalizedPhone,
        isActive: true,
      },
      include: {
        business: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const directBlock = matches.some(
      (m) =>
        m.severity === 'BLOCKED' &&
        (m.businessId === null || (businessId && m.businessId === businessId)),
    );

    const flaggedInOtherBusiness = matches.some(
      (m) => businessId && m.businessId !== null && m.businessId !== businessId,
    );

    return {
      normalizedPhone,
      status: directBlock
        ? 'BLOCKED'
        : matches.length > 0 || flaggedInOtherBusiness
          ? 'WARNING'
          : 'SAFE',
      matchCount: matches.length,
      flaggedInOtherBusiness,
      matches,
    };
  }

  async deactivate(user: AuthenticatedUser, entryId: string) {
    const existing = await this.prisma.client.fraudBlacklistEntry.findFirst({
      where: { id: entryId, organizationId: user.organizationId, isActive: true },
    });
    if (!existing) {
      throw new NotFoundException('Fraud blacklist entry not found.');
    }

    if (existing.businessId === null && !user.isSuperAdmin) {
      throw new ForbiddenException(
        'Only Super Admin can remove Mother Global blacklist entries.',
      );
    }

    await this.prisma.client.fraudBlacklistEntry.update({
      where: { id: entryId },
      data: { isActive: false },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId: existing.businessId,
      actorUserId: user.id,
      action: 'FRAUD_BLACKLIST_REMOVED',
      entityType: 'FraudBlacklistEntry',
      entityId: entryId,
      before: { normalizedPhone: existing.normalizedPhone, reason: existing.reason },
    });

    return { removed: true, id: entryId };
  }
}
