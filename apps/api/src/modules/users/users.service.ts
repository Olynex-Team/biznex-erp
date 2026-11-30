import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@biznex/database';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import {
  CreateUserDto,
  UpdateUserMembershipsDto,
  UpdateUserStatusDto,
} from './users.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthenticatedUser) {
    return this.prisma.client.user.findMany({
      where: { organizationId: actor.organizationId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        isSuperAdmin: true,
        isActive: true,
        totpEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          where: { isActive: true },
          select: {
            id: true,
            businessId: true,
            role: true,
            business: {
              select: { id: true, name: true, slug: true, invoicePrefix: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(actor: AuthenticatedUser, dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.client.user.findUnique({
      where: { email },
    });
    if (existing) {
      throw new ConflictException(`User with email "${email}" already exists.`);
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const created = await this.prisma.client.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          organizationId: actor.organizationId,
          email,
          fullName: dto.fullName.trim(),
          phone: dto.phone?.trim() || null,
          passwordHash,
          isSuperAdmin: Boolean(dto.isSuperAdmin),
        },
      });

      if (dto.assignments && dto.assignments.length > 0) {
        // Verify all target businesses belong to this Organization
        const bizIds = dto.assignments.map((a) => a.businessId);
        const validBusinesses = await tx.business.findMany({
          where: { organizationId: actor.organizationId, id: { in: bizIds } },
          select: { id: true },
        });
        const validSet = new Set(validBusinesses.map((b) => b.id));

        await tx.businessMembership.createMany({
          data: dto.assignments
            .filter((a) => validSet.has(a.businessId))
            .map((a) => ({
              organizationId: actor.organizationId,
              businessId: a.businessId,
              userId: user.id,
              role: a.role as UserRole,
            })),
        });
      }

      return tx.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          isSuperAdmin: true,
          isActive: true,
          memberships: {
            include: {
              business: { select: { id: true, name: true, slug: true } },
            },
          },
        },
      });
    });

    await this.audit.log({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: created.id,
      after: {
        email: created.email,
        isSuperAdmin: created.isSuperAdmin,
        assignmentsCount: created.memberships.length,
      },
    });

    return created;
  }

  async updateMemberships(
    actor: AuthenticatedUser,
    userId: string,
    dto: UpdateUserMembershipsDto,
  ) {
    const target = await this.prisma.client.user.findFirst({
      where: { id: userId, organizationId: actor.organizationId },
    });
    if (!target) {
      throw new NotFoundException('User not found in organization.');
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      await tx.businessMembership.deleteMany({
        where: { userId, organizationId: actor.organizationId },
      });

      if (dto.assignments.length > 0) {
        const bizIds = dto.assignments.map((a) => a.businessId);
        const validBusinesses = await tx.business.findMany({
          where: { organizationId: actor.organizationId, id: { in: bizIds } },
          select: { id: true },
        });
        const validSet = new Set(validBusinesses.map((b) => b.id));

        await tx.businessMembership.createMany({
          data: dto.assignments
            .filter((a) => validSet.has(a.businessId))
            .map((a) => ({
              organizationId: actor.organizationId,
              businessId: a.businessId,
              userId,
              role: a.role as UserRole,
            })),
        });
      }

      return tx.businessMembership.findMany({
        where: { userId, organizationId: actor.organizationId },
        include: {
          business: { select: { id: true, name: true, slug: true } },
        },
      });
    });

    await this.audit.log({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      action: 'USER_MEMBERSHIPS_UPDATED',
      entityType: 'User',
      entityId: userId,
      after: dto.assignments,
    });

    return { userId, memberships: updated };
  }

  async updateStatus(
    actor: AuthenticatedUser,
    userId: string,
    dto: UpdateUserStatusDto,
  ) {
    const target = await this.prisma.client.user.findFirst({
      where: { id: userId, organizationId: actor.organizationId },
    });
    if (!target) {
      throw new NotFoundException('User not found in organization.');
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { isActive: dto.isActive },
        select: { id: true, email: true, fullName: true, isActive: true },
      });

      if (!dto.isActive) {
        await tx.refreshSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return user;
    });

    await this.audit.log({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      action: dto.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: userId,
      after: { isActive: dto.isActive },
    });

    return updated;
  }
}
