import { Injectable } from '@nestjs/common';
import { Prisma } from '@biznex/database';
import { serializePoishaJson } from '@biznex/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntryInput {
  organizationId: string;
  businessId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditEntryInput) {
    return this.prisma.client.auditLog.create({
      data: {
        organizationId: input.organizationId,
        businessId: input.businessId ?? null,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        beforeJson:
          input.before !== undefined
            ? (serializePoishaJson(input.before) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        afterJson:
          input.after !== undefined
            ? (serializePoishaJson(input.after) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }
}
