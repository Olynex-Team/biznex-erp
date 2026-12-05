import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus } from '@biznex/database';
import { bdtToPoisha, hasPermission, normalizeBdPhone, UserRole } from '@biznex/shared';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { UpdateCustomerDto, UpsertCustomerDto } from './customers.dto';
import { computeCustomerCohortLtv } from './cohort.util';

export type CustomerRiskTier = 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED' | 'NEW';

export interface CustomerCrmQuery {
  search?: string;
  risk?: string;
  segment?: string;
  businessId?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  private computeRiskTier(params: {
    deliveredCount: number;
    returnedCount: number;
    localDeliveryRatePct: number | null;
    bdSuccessRatePct: number | null;
    bdTotalParcels: number;
    hasDirectBlock: boolean;
    hasWarningMatch: boolean;
  }): CustomerRiskTier {
    if (params.hasDirectBlock) return 'BLOCKED';
    if (
      (params.bdTotalParcels >= 3 &&
        params.bdSuccessRatePct !== null &&
        params.bdSuccessRatePct < 55) ||
      (params.returnedCount >= 2 &&
        params.localDeliveryRatePct !== null &&
        params.localDeliveryRatePct < 50)
    ) {
      return 'RISK';
    }
    if (
      params.hasWarningMatch ||
      (params.bdTotalParcels >= 3 &&
        params.bdSuccessRatePct !== null &&
        params.bdSuccessRatePct < 80) ||
      params.returnedCount >= 1
    ) {
      return 'WARNING';
    }
    if (params.deliveredCount === 0 && params.bdTotalParcels === 0) {
      return 'NEW';
    }
    return 'SAFE';
  }

  async listBusinessCustomers(
    organizationId: string,
    businessId: string,
    query: CustomerCrmQuery,
  ) {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));

    const [orders, sisterOrders, scores, blacklist, persistedCustomers] =
      await Promise.all([
        this.prisma.client.order.findMany({
          where: {
            organizationId,
            businessId,
            normalizedPhone: { not: '01000000000' },
          },
          select: {
            id: true,
            customerName: true,
            customerPhone: true,
            normalizedPhone: true,
            customerAddress: true,
            district: true,
            upazila: true,
            status: true,
            totalPoisha: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.client.order.findMany({
          where: {
            organizationId,
            businessId: { not: businessId },
            normalizedPhone: { not: '01000000000' },
          },
          select: {
            normalizedPhone: true,
            businessId: true,
          },
        }),
        this.prisma.client.fraudScoreCache.findMany({
          where: { organizationId },
        }),
        this.prisma.client.fraudBlacklistEntry.findMany({
          where: { organizationId, isActive: true },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.client.customer.findMany({
          where: { organizationId, businessId, isActive: true },
          orderBy: { updatedAt: 'desc' },
        }),
      ]);

    const persistedMap = new Map(
      persistedCustomers.map((pc) => [pc.normalizedPhone, pc]),
    );

    const scoreMap = new Map(scores.map((s) => [s.normalizedPhone, s]));
    const sisterBizMap = new Map<string, Set<string>>();
    for (const s of sisterOrders) {
      const set = sisterBizMap.get(s.normalizedPhone) || new Set<string>();
      set.add(s.businessId);
      sisterBizMap.set(s.normalizedPhone, set);
    }

    const blacklistMap = new Map<string, typeof blacklist>();
    for (const b of blacklist) {
      if (b.businessId !== null && b.businessId !== businessId) continue;
      const list = blacklistMap.get(b.normalizedPhone) || [];
      list.push(b);
      blacklistMap.set(b.normalizedPhone, list);
    }

    const aggMap = new Map<
      string,
      {
        normalizedPhone: string;
        latestName: string;
        latestAddress: string;
        latestDistrict: string | null;
        lastOrderAt: Date;
        totalOrders: number;
        deliveredCount: number;
        returnedCount: number;
        cancelledCount: number;
        lifetimeSpendPoisha: bigint;
      }
    >();

    for (const o of orders) {
      const phone = normalizeBdPhone(o.normalizedPhone) || o.normalizedPhone;
      if (!phone) continue;
      const existing = aggMap.get(phone);
      const isDelivered =
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED;
      const isReturned = o.status === OrderStatus.RETURNED;
      const isCancelled = o.status === OrderStatus.CANCELLED;

      if (!existing) {
        aggMap.set(phone, {
          normalizedPhone: phone,
          latestName: o.customerName,
          latestAddress: o.customerAddress,
          latestDistrict: o.district ?? null,
          lastOrderAt: o.createdAt,
          totalOrders: 1,
          deliveredCount: isDelivered ? 1 : 0,
          returnedCount: isReturned ? 1 : 0,
          cancelledCount: isCancelled ? 1 : 0,
          lifetimeSpendPoisha: isDelivered ? o.totalPoisha : 0n,
        });
      } else {
        existing.totalOrders += 1;
        if (isDelivered) {
          existing.deliveredCount += 1;
          existing.lifetimeSpendPoisha += o.totalPoisha;
        }
        if (isReturned) existing.returnedCount += 1;
        if (isCancelled) existing.cancelledCount += 1;
      }
    }

    for (const pc of persistedCustomers) {
      if (!aggMap.has(pc.normalizedPhone)) {
        aggMap.set(pc.normalizedPhone, {
          normalizedPhone: pc.normalizedPhone,
          latestName: pc.name,
          latestAddress: pc.address || '',
          latestDistrict: pc.district ?? null,
          lastOrderAt: pc.updatedAt,
          totalOrders: 0,
          deliveredCount: 0,
          returnedCount: 0,
          cancelledCount: 0,
          lifetimeSpendPoisha: 0n,
        });
      }
    }

    const sixtyDaysAgo = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const allCustomers = [...aggMap.values()].map((c) => {
      const persisted = persistedMap.get(c.normalizedPhone);
      const shipped = c.deliveredCount + c.returnedCount;
      const localDeliveryRatePct =
        shipped > 0 ? Math.round((c.deliveredCount / shipped) * 1000) / 10 : null;
      const sc = scoreMap.get(c.normalizedPhone);
      const bl = blacklistMap.get(c.normalizedPhone) || [];
      const directBlock = bl.find((b) => b.severity === 'BLOCKED');
      const riskTier = this.computeRiskTier({
        deliveredCount: c.deliveredCount,
        returnedCount: c.returnedCount,
        localDeliveryRatePct,
        bdSuccessRatePct: sc?.successRatePct ?? null,
        bdTotalParcels: sc?.totalParcels ?? 0,
        hasDirectBlock: Boolean(directBlock),
        hasWarningMatch: bl.length > 0,
      });

      const sisterCount = sisterBizMap.get(c.normalizedPhone)?.size ?? 0;

      return {
        ...c,
        customerId: persisted?.id ?? null,
        email: persisted?.email ?? null,
        creditLimitPoisha: persisted?.creditLimitPoisha ?? 0n,
        tags: persisted?.tags ?? [],
        note: persisted?.note ?? null,
        localDeliveryRatePct,
        bdSuccessRatePct: sc?.successRatePct ?? null,
        bdTotalParcels: sc?.totalParcels ?? 0,
        bdDelivered: sc?.totalDelivered ?? 0,
        sisterBusinessCount: sisterCount,
        isBlacklisted: bl.length > 0,
        blacklistEntryId: directBlock?.id || bl[0]?.id || null,
        blacklistReason: directBlock?.reason || bl[0]?.reason || null,
        riskTier,
      };
    });

    const summary = {
      totalCustomers: allCustomers.length,
      repeatBuyersCount: allCustomers.filter((c) => c.deliveredCount >= 2).length,
      highValueCount: allCustomers.filter((c) => c.lifetimeSpendPoisha >= 500000n).length,
      blockedCount: allCustomers.filter(
        (c) => c.riskTier === 'BLOCKED' || c.riskTier === 'RISK',
      ).length,
      crossBrandCount: allCustomers.filter((c) => c.sisterBusinessCount > 0).length,
    };

    const qSearch = query.search?.trim().toLowerCase();
    const qNorm = query.search ? normalizeBdPhone(query.search) : null;

    const filtered = allCustomers.filter((c) => {
      if (query.risk && query.risk !== 'ALL' && c.riskTier !== query.risk) {
        return false;
      }
      if (query.segment && query.segment !== 'ALL') {
        if (query.segment === 'REPEAT_BUYERS' && c.deliveredCount < 2) return false;
        if (query.segment === 'HIGH_VALUE' && c.lifetimeSpendPoisha < 500000n) {
          return false;
        }
        if (
          query.segment === 'HIGH_RTO' &&
          c.riskTier !== 'RISK' &&
          c.riskTier !== 'BLOCKED' &&
          c.returnedCount < 1
        ) {
          return false;
        }
        if (query.segment === 'CROSS_BRAND' && c.sisterBusinessCount === 0) {
          return false;
        }
        if (
          query.segment === 'INACTIVE_60D' &&
          c.lastOrderAt.getTime() > sixtyDaysAgo
        ) {
          return false;
        }
      }
      if (qSearch) {
        const hit =
          c.latestName.toLowerCase().includes(qSearch) ||
          c.normalizedPhone.includes(qSearch) ||
          (qNorm ? c.normalizedPhone.includes(qNorm) : false) ||
          c.latestAddress.toLowerCase().includes(qSearch) ||
          (c.latestDistrict || '').toLowerCase().includes(qSearch);
        if (!hit) return false;
      }
      return true;
    });

    const total = filtered.length;
    const items = filtered.slice((page - 1) * limit, page * limit);

    return { items, total, page, limit, summary };
  }

  async listMotherCustomers(user: AuthenticatedUser, query: CustomerCrmQuery) {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));

    const accessibleBusinesses = user.isSuperAdmin
      ? await this.prisma.client.business.findMany({
          where: { organizationId: user.organizationId, isActive: true },
          select: { id: true, name: true, invoicePrefix: true },
          orderBy: { name: 'asc' },
        })
      : await this.prisma.client.business.findMany({
          where: {
            organizationId: user.organizationId,
            isActive: true,
            id: {
              in: user.memberships
                .filter((m) => hasPermission(m.role as UserRole, 'orders:read'))
                .map((m) => m.businessId),
            },
          },
          select: { id: true, name: true, invoicePrefix: true },
          orderBy: { name: 'asc' },
        });

    const bizMap = new Map(accessibleBusinesses.map((b) => [b.id, b]));
    const allowedIds = accessibleBusinesses.map((b) => b.id);
    if (allowedIds.length === 0) {
      return {
        items: [],
        total: 0,
        page,
        limit,
        businesses: [],
        summary: {
          totalCustomers: 0,
          repeatBuyersCount: 0,
          highValueCount: 0,
          blockedCount: 0,
          crossBrandCount: 0,
        },
      };
    }

    const [orders, scores, blacklist] = await Promise.all([
      this.prisma.client.order.findMany({
        where: {
          organizationId: user.organizationId,
          businessId: { in: allowedIds },
          normalizedPhone: { not: '01000000000' },
        },
        select: {
          businessId: true,
          customerName: true,
          normalizedPhone: true,
          customerAddress: true,
          district: true,
          status: true,
          totalPoisha: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.client.fraudScoreCache.findMany({
        where: { organizationId: user.organizationId },
      }),
      this.prisma.client.fraudBlacklistEntry.findMany({
        where: { organizationId: user.organizationId, isActive: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const scoreMap = new Map(scores.map((s) => [s.normalizedPhone, s]));
    const blacklistMap = new Map<string, typeof blacklist>();
    for (const b of blacklist) {
      const list = blacklistMap.get(b.normalizedPhone) || [];
      list.push(b);
      blacklistMap.set(b.normalizedPhone, list);
    }

    const aggMap = new Map<
      string,
      {
        normalizedPhone: string;
        latestName: string;
        latestAddress: string;
        latestDistrict: string | null;
        lastOrderAt: Date;
        totalOrders: number;
        deliveredCount: number;
        returnedCount: number;
        cancelledCount: number;
        lifetimeSpendPoisha: bigint;
        businessIds: Set<string>;
      }
    >();

    for (const o of orders) {
      const phone = normalizeBdPhone(o.normalizedPhone) || o.normalizedPhone;
      if (!phone) continue;
      const isDelivered =
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED;
      const isReturned = o.status === OrderStatus.RETURNED;
      const isCancelled = o.status === OrderStatus.CANCELLED;

      const cur = aggMap.get(phone);
      if (!cur) {
        aggMap.set(phone, {
          normalizedPhone: phone,
          latestName: o.customerName,
          latestAddress: o.customerAddress,
          latestDistrict: o.district ?? null,
          lastOrderAt: o.createdAt,
          totalOrders: 1,
          deliveredCount: isDelivered ? 1 : 0,
          returnedCount: isReturned ? 1 : 0,
          cancelledCount: isCancelled ? 1 : 0,
          lifetimeSpendPoisha: isDelivered ? o.totalPoisha : 0n,
          businessIds: new Set([o.businessId]),
        });
      } else {
        cur.totalOrders += 1;
        cur.businessIds.add(o.businessId);
        if (isDelivered) {
          cur.deliveredCount += 1;
          cur.lifetimeSpendPoisha += o.totalPoisha;
        }
        if (isReturned) cur.returnedCount += 1;
        if (isCancelled) cur.cancelledCount += 1;
      }
    }

    const sixtyDaysAgo = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const allCustomers = [...aggMap.values()].map((c) => {
      const shipped = c.deliveredCount + c.returnedCount;
      const localDeliveryRatePct =
        shipped > 0 ? Math.round((c.deliveredCount / shipped) * 1000) / 10 : null;
      const sc = scoreMap.get(c.normalizedPhone);
      const bl = blacklistMap.get(c.normalizedPhone) || [];
      const globalOrDirect =
        bl.find((b) => b.businessId === null && b.severity === 'BLOCKED') ||
        bl.find((b) => b.severity === 'BLOCKED');

      const riskTier = this.computeRiskTier({
        deliveredCount: c.deliveredCount,
        returnedCount: c.returnedCount,
        localDeliveryRatePct,
        bdSuccessRatePct: sc?.successRatePct ?? null,
        bdTotalParcels: sc?.totalParcels ?? 0,
        hasDirectBlock: Boolean(globalOrDirect),
        hasWarningMatch: bl.length > 0,
      });

      return {
        normalizedPhone: c.normalizedPhone,
        latestName: c.latestName,
        latestAddress: c.latestAddress,
        latestDistrict: c.latestDistrict,
        lastOrderAt: c.lastOrderAt,
        totalOrders: c.totalOrders,
        deliveredCount: c.deliveredCount,
        returnedCount: c.returnedCount,
        cancelledCount: c.cancelledCount,
        lifetimeSpendPoisha: c.lifetimeSpendPoisha,
        localDeliveryRatePct,
        bdSuccessRatePct: sc?.successRatePct ?? null,
        bdTotalParcels: sc?.totalParcels ?? 0,
        brands: [...c.businessIds]
          .map((id) => bizMap.get(id))
          .filter((b): b is NonNullable<typeof b> => Boolean(b)),
        isBlacklisted: bl.length > 0,
        blacklistEntryId: globalOrDirect?.id || bl[0]?.id || null,
        blacklistReason: globalOrDirect?.reason || bl[0]?.reason || null,
        riskTier,
      };
    });

    const summary = {
      totalCustomers: allCustomers.length,
      repeatBuyersCount: allCustomers.filter((c) => c.deliveredCount >= 2).length,
      highValueCount: allCustomers.filter((c) => c.lifetimeSpendPoisha >= 500000n).length,
      blockedCount: allCustomers.filter(
        (c) => c.riskTier === 'BLOCKED' || c.riskTier === 'RISK',
      ).length,
      crossBrandCount: allCustomers.filter((c) => c.brands.length > 1).length,
    };

    const qSearch = query.search?.trim().toLowerCase();
    const qNorm = query.search ? normalizeBdPhone(query.search) : null;

    const filtered = allCustomers.filter((c) => {
      if (
        query.businessId &&
        query.businessId !== 'ALL' &&
        !c.brands.some((b) => b.id === query.businessId)
      ) {
        return false;
      }
      if (query.risk && query.risk !== 'ALL' && c.riskTier !== query.risk) {
        return false;
      }
      if (query.segment && query.segment !== 'ALL') {
        if (query.segment === 'REPEAT_BUYERS' && c.deliveredCount < 2) return false;
        if (query.segment === 'HIGH_VALUE' && c.lifetimeSpendPoisha < 500000n) {
          return false;
        }
        if (
          query.segment === 'HIGH_RTO' &&
          c.riskTier !== 'RISK' &&
          c.riskTier !== 'BLOCKED' &&
          c.returnedCount < 1
        ) {
          return false;
        }
        if (query.segment === 'CROSS_BRAND' && c.brands.length < 2) return false;
        if (
          query.segment === 'INACTIVE_60D' &&
          c.lastOrderAt.getTime() > sixtyDaysAgo
        ) {
          return false;
        }
      }
      if (qSearch) {
        const hit =
          c.latestName.toLowerCase().includes(qSearch) ||
          c.normalizedPhone.includes(qSearch) ||
          (qNorm ? c.normalizedPhone.includes(qNorm) : false) ||
          c.latestAddress.toLowerCase().includes(qSearch) ||
          (c.latestDistrict || '').toLowerCase().includes(qSearch);
        if (!hit) return false;
      }
      return true;
    });

    const total = filtered.length;
    const items = filtered.slice((page - 1) * limit, page * limit);

    return {
      items,
      total,
      page,
      limit,
      summary,
      businesses: accessibleBusinesses,
    };
  }

  async upsertCustomer(
    user: AuthenticatedUser,
    businessId: string,
    dto: UpsertCustomerDto,
  ) {
    const normalizedPhone =
      normalizeBdPhone(dto.phone) || dto.phone.replace(/[^\d]/g, '');
    if (!normalizedPhone || normalizedPhone.length < 7) {
      throw new BadRequestException('Please provide a valid customer phone number.');
    }

    return this.prisma.client.customer.upsert({
      where: {
        businessId_normalizedPhone: { businessId, normalizedPhone },
      },
      update: {
        name: dto.name.trim(),
        phone: dto.phone.trim(),
        ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
        ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
        ...(dto.district !== undefined ? { district: dto.district.trim() || null } : {}),
        ...(dto.upazila !== undefined ? { upazila: dto.upazila.trim() || null } : {}),
        ...(dto.creditLimitBdt !== undefined
          ? { creditLimitPoisha: bdtToPoisha(dto.creditLimitBdt) }
          : {}),
        ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
        ...(dto.note !== undefined ? { note: dto.note.trim() || null } : {}),
        isActive: true,
      },
      create: {
        organizationId: user.organizationId,
        businessId,
        normalizedPhone,
        name: dto.name.trim(),
        phone: dto.phone.trim(),
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        district: dto.district?.trim() || null,
        upazila: dto.upazila?.trim() || null,
        creditLimitPoisha: bdtToPoisha(dto.creditLimitBdt ?? 0),
        tags: dto.tags ?? [],
        note: dto.note?.trim() || null,
      },
    });
  }

  async updateCustomer(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: UpdateCustomerDto,
  ) {
    const existing = await this.prisma.client.customer.findFirst({
      where: { id: customerId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Customer record not found.');

    return this.prisma.client.customer.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
        ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
        ...(dto.district !== undefined ? { district: dto.district.trim() || null } : {}),
        ...(dto.upazila !== undefined ? { upazila: dto.upazila.trim() || null } : {}),
        ...(dto.creditLimitBdt !== undefined
          ? { creditLimitPoisha: bdtToPoisha(dto.creditLimitBdt) }
          : {}),
        ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
        ...(dto.note !== undefined ? { note: dto.note.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async getCustomerCohorts(
    organizationId: string,
    businessId: string,
    months = 6,
  ) {
    const deliveredOrders = await this.prisma.client.order.findMany({
      where: {
        organizationId,
        businessId,
        status: { in: [OrderStatus.DELIVERED, OrderStatus.PARTIAL_DELIVERED] },
      },
      select: {
        normalizedPhone: true,
        createdAt: true,
        totalPoisha: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    return computeCustomerCohortLtv(
      deliveredOrders,
      Math.min(12, Math.max(1, months || 6)),
    );
  }
}
