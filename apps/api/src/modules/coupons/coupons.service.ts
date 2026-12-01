import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CouponType, OrderStatus } from '@biznex/database';
import { bdtToPoisha, normalizeBdPhone, poishaToBdt } from '@biznex/shared';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { evaluateCoupon } from './coupon-calc.util';
import { CreateCouponDto, UpdateCouponDto, ValidateCouponDto } from './coupons.dto';

@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
  ) {}

  async list(organizationId: string, businessId: string) {
    return this.prisma.client.coupon.findMany({
      where: { organizationId, businessId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateCouponDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.client.coupon.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) {
      throw new ConflictException(`Coupon code "${code}" already exists.`);
    }

    const created = await this.prisma.client.coupon.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        code,
        type: dto.type as CouponType,
        value: Number(dto.value),
        minOrderPoisha: bdtToPoisha(dto.minOrderBdt ?? 0),
        maxDiscountPoisha:
          dto.maxDiscountBdt !== undefined && dto.maxDiscountBdt > 0
            ? bdtToPoisha(dto.maxDiscountBdt)
            : null,
        usageLimit: dto.usageLimit ?? 0,
        perCustomerLimit: dto.perCustomerLimit ?? 0,
        validFrom: new Date(dto.validFrom),
        validTo: new Date(dto.validTo),
        applicableProductIds: dto.applicableProductIds ?? [],
        applicableCategories: dto.applicableCategories ?? [],
        isActive: dto.isActive ?? true,
        createdById: user.id,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'COUPON_CREATED',
      entityType: 'Coupon',
      entityId: created.id,
      after: { code: created.code, type: created.type, value: created.value },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'coupon.updated', {
      code: created.code,
      action: 'CREATED',
      isActive: created.isActive,
    });

    return created;
  }

  async update(
    user: AuthenticatedUser,
    businessId: string,
    couponId: string,
    dto: UpdateCouponDto,
  ) {
    const existing = await this.prisma.client.coupon.findFirst({
      where: { id: couponId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Coupon not found.');

    const updated = await this.prisma.client.coupon.update({
      where: { id: couponId },
      data: {
        ...(dto.type !== undefined ? { type: dto.type as CouponType } : {}),
        ...(dto.value !== undefined ? { value: Number(dto.value) } : {}),
        ...(dto.minOrderBdt !== undefined
          ? { minOrderPoisha: bdtToPoisha(dto.minOrderBdt) }
          : {}),
        ...(dto.maxDiscountBdt !== undefined
          ? {
              maxDiscountPoisha:
                dto.maxDiscountBdt !== null && dto.maxDiscountBdt > 0
                  ? bdtToPoisha(dto.maxDiscountBdt)
                  : null,
            }
          : {}),
        ...(dto.usageLimit !== undefined ? { usageLimit: dto.usageLimit } : {}),
        ...(dto.perCustomerLimit !== undefined
          ? { perCustomerLimit: dto.perCustomerLimit }
          : {}),
        ...(dto.validFrom !== undefined ? { validFrom: new Date(dto.validFrom) } : {}),
        ...(dto.validTo !== undefined ? { validTo: new Date(dto.validTo) } : {}),
        ...(dto.applicableProductIds !== undefined
          ? { applicableProductIds: dto.applicableProductIds }
          : {}),
        ...(dto.applicableCategories !== undefined
          ? { applicableCategories: dto.applicableCategories }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'coupon.updated', {
      code: updated.code,
      action: 'UPDATED',
      isActive: updated.isActive,
    });

    return updated;
  }

  async remove(
    user: AuthenticatedUser,
    businessId: string,
    couponId: string,
  ) {
    const existing = await this.prisma.client.coupon.findFirst({
      where: { id: couponId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Coupon not found.');

    await this.prisma.client.coupon.delete({ where: { id: couponId } });

    void this.webhooks.broadcast(user.organizationId, businessId, 'coupon.updated', {
      code: existing.code,
      action: 'DELETED',
      isActive: false,
    });

    return { deleted: true, code: existing.code };
  }

  async validateCoupon(
    organizationId: string,
    businessId: string,
    dto: ValidateCouponDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const coupon = await this.prisma.client.coupon.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (!coupon || coupon.organizationId !== organizationId) {
      return {
        valid: false,
        reason: `Coupon "${code}" not found.`,
        discountBdt: 0,
        freeShipping: false,
        effectiveShippingDiscountBdt: 0,
        coupon: null,
      };
    }

    let customerUsedCount = 0;
    if (dto.customerPhone && coupon.perCustomerLimit > 0) {
      const normalized =
        normalizeBdPhone(dto.customerPhone) ||
        dto.customerPhone.replace(/[^\d]/g, '');
      if (normalized) {
        customerUsedCount = await this.prisma.client.order.count({
          where: {
            organizationId,
            businessId,
            normalizedPhone: normalized,
            couponCode: code,
            status: { not: OrderStatus.CANCELLED },
          },
        });
      }
    }

    const evalRes = evaluateCoupon(
      {
        code: coupon.code,
        type: coupon.type,
        value: coupon.value,
        minOrderPoisha: coupon.minOrderPoisha,
        maxDiscountPoisha: coupon.maxDiscountPoisha,
        usageLimit: coupon.usageLimit,
        usedCount: coupon.usedCount,
        perCustomerLimit: coupon.perCustomerLimit,
        validFrom: coupon.validFrom,
        validTo: coupon.validTo,
        applicableProductIds: coupon.applicableProductIds,
        applicableCategories: coupon.applicableCategories,
        isActive: coupon.isActive,
      },
      {
        subtotalPoisha: bdtToPoisha(dto.subtotalBdt),
        deliveryChargePoisha: bdtToPoisha(dto.deliveryChargeBdt ?? 0),
        customerUsedCount,
        itemProductIds: dto.productIds,
        itemCategories: dto.categories,
      },
    );

    return {
      valid: evalRes.valid,
      reason: evalRes.reason ?? null,
      discountBdt: poishaToBdt(evalRes.discountPoisha),
      freeShipping: evalRes.freeShipping,
      effectiveShippingDiscountBdt: poishaToBdt(
        evalRes.effectiveShippingDiscountPoisha,
      ),
      coupon: {
        id: coupon.id,
        code: coupon.code,
        type: coupon.type,
        value: coupon.value,
      },
    };
  }
}
