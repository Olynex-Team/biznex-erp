import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, ReturnInspectionStatus } from '@biznex/database';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { StockAdjustmentActionDto } from '../inventory/inventory.dto';
import { MotherService } from '../mother/mother.service';
import { MobileBarcodeQuickActionDto } from './mobile.dto';

@Injectable()
export class MobileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly mother: MotherService,
  ) {}

  /**
   * Single-roundtrip Android/iOS app bootstrap payload optimized for Bangladesh mobile networks.
   */
  async getBootstrap(user: AuthenticatedUser) {
    const [org, businesses] = await Promise.all([
      this.prisma.client.organization.findUnique({
        where: { id: user.organizationId },
        select: { id: true, name: true, slug: true, currency: true, timezone: true, planTier: true },
      }),
      user.isSuperAdmin
        ? this.prisma.client.business.findMany({
            where: { organizationId: user.organizationId, isActive: true },
            select: {
              id: true,
              name: true,
              slug: true,
              invoicePrefix: true,
              templateKey: true,
              featureFlags: true,
            },
            orderBy: { createdAt: 'asc' },
          })
        : this.prisma.client.businessMembership
            .findMany({
              where: { organizationId: user.organizationId, userId: user.id, isActive: true },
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
            })
            .then((ms) => ms.filter((m) => m.business.isActive).map((m) => m.business)),
    ]);

    return {
      apiVersion: '1.0',
      serverTime: new Date().toISOString(),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        isSuperAdmin: user.isSuperAdmin,
      },
      organization: org,
      businesses,
    };
  }

  /**
   * Compact Owner Pulse screen payload for the Mother Dashboard Android Home Widget.
   */
  async getOwnerPulse(user: AuthenticatedUser) {
    const [overview, pendingReturns, pendingOrders] = await Promise.all([
      this.mother.getOverview(user),
      this.prisma.client.returnInspection.count({
        where: {
          organizationId: user.organizationId,
          status: ReturnInspectionStatus.PENDING_INSPECTION,
        },
      }),
      this.prisma.client.order.count({
        where: {
          organizationId: user.organizationId,
          status: OrderStatus.PENDING,
        },
      }),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      kpis: {
        totalRevenuePoisha: overview.consolidated.totalRevenuePoisha,
        groupNetProfitPoisha: overview.consolidated.groupNetProfitAfterHqPoisha,
        cashBankMfsPoisha: overview.consolidated.totalCashBankMfsPoisha,
        courierReceivablePoisha: overview.consolidated.totalCourierReceivablePoisha,
        b2bReceivablePoisha: overview.consolidated.totalB2bReceivablePoisha,
        payablesPoisha: overview.consolidated.totalPayablePoisha,
        pendingRawOrders: pendingOrders,
        pendingReturnInspections: pendingReturns,
      },
      businesses: overview.businesses.map((b) => ({
        id: b.id,
        name: b.name,
        prefix: b.invoicePrefix,
        revenuePoisha: b.financials.revenuePoisha,
        netProfitPoisha: b.financials.netProfitPoisha,
        marginPct: b.financials.profitMarginPct,
      })),
    };
  }

  /**
   * Ultra-fast Warehouse Android Barcode Scanner Lookup:
   * Resolves a scanned barcode, SKU, OR order number / courier tracking code.
   */
  async lookupBarcode(
    organizationId: string,
    businessId: string,
    rawCode: string,
  ) {
    const code = rawCode.trim();
    const upper = code.toUpperCase();

    const variant = await this.prisma.client.productVariant.findFirst({
      where: {
        organizationId,
        businessId,
        OR: [{ barcode: code }, { sku: upper }],
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            category: true,
            sourcingMode: true,
            trackExpiry: true,
            lowStockAlertAt: true,
          },
        },
        stockLevels: {
          include: { warehouse: { select: { name: true, code: true } } },
        },
        stockBatches: {
          where: { remainingQuantity: { gt: 0 } },
          orderBy: [{ expiresAt: 'asc' }, { receivedAt: 'asc' }],
          take: 5,
          select: {
            id: true,
            batchCode: true,
            remainingQuantity: true,
            unitCostPoisha: true,
            expiresAt: true,
          },
        },
      },
    });

    if (variant) {
      const onHand = variant.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
      const allocated = variant.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
      const damaged = variant.stockLevels.reduce((s, l) => s + l.quantityDamaged, 0);

      return {
        matchType: 'PRODUCT_VARIANT',
        variant: {
          id: variant.id,
          sku: variant.sku,
          barcode: variant.barcode,
          variantName: variant.variantName,
          product: variant.product,
          retailPricePoisha: variant.retailPricePoisha,
          posPricePoisha: variant.posPricePoisha,
          defaultCostPoisha: variant.defaultCostPoisha,
          stock: {
            onHand,
            allocated,
            available: Math.max(0, onHand - allocated),
            damaged,
          },
          activeBatches: variant.stockBatches,
        },
      };
    }

    const order = await this.prisma.client.order.findFirst({
      where: {
        organizationId,
        businessId,
        OR: [
          { orderNumber: upper },
          { shipment: { trackingCode: code } },
          { shipment: { consignmentId: code } },
        ],
      },
      include: {
        items: { select: { sku: true, title: true, quantity: true } },
        shipment: {
          select: { provider: true, trackingCode: true, status: true },
        },
      },
    });

    if (order) {
      return {
        matchType: 'ORDER_PARCEL',
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          codAmountPoisha: order.codAmountPoisha,
          items: order.items,
          shipment: order.shipment,
        },
      };
    }

    throw new NotFoundException(`No SKU, barcode, or parcel found matching "${code}".`);
  }

  /**
   * One-tap Android Warehouse Scanner action: Receive Stock, Damage Write-off, or Mark Order Packed.
   */
  async executeBarcodeAction(
    user: AuthenticatedUser,
    businessId: string,
    dto: MobileBarcodeQuickActionDto,
  ) {
    const code = dto.code.trim();
    const upper = code.toUpperCase();

    if (dto.action === 'MARK_ORDER_PACKED') {
      const order = await this.prisma.client.order.findFirst({
        where: {
          organizationId: user.organizationId,
          businessId,
          OR: [{ orderNumber: upper }, { shipment: { trackingCode: code } }],
        },
      });
      if (!order) {
        throw new NotFoundException(`Order/parcel "${code}" not found.`);
      }
      const updated = await this.prisma.client.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.PACKING },
        select: { id: true, orderNumber: true, status: true },
      });
      return { action: dto.action, order: updated };
    }

    const variant = await this.prisma.client.productVariant.findFirst({
      where: {
        organizationId: user.organizationId,
        businessId,
        OR: [{ barcode: code }, { sku: upper }],
      },
    });
    if (!variant) {
      throw new NotFoundException(`Product barcode/SKU "${code}" not found.`);
    }

    const qty = dto.quantity ?? 1;
    if (dto.action === 'RECEIVE_STOCK') {
      const unitCostBdt =
        dto.unitCostBdt !== undefined && dto.unitCostBdt > 0
          ? dto.unitCostBdt
          : Number(variant.defaultCostPoisha) / 100;
      const res = await this.inventory.receiveStock(user, businessId, {
        variantId: variant.id,
        quantity: qty,
        unitCostBdt,
        note: dto.note || 'Received via Android Barcode Scanner',
      });
      return { action: dto.action, result: res };
    }

    if (dto.action === 'DAMAGE_WRITE_OFF') {
      const res = await this.inventory.adjustStock(user, businessId, {
        variantId: variant.id,
        action: StockAdjustmentActionDto.DAMAGE_EXPIRY,
        quantity: qty,
        reason: dto.note || 'Damaged stock scanned via Android Warehouse App',
      });
      return { action: dto.action, result: res };
    }

    throw new BadRequestException('Unsupported scanner action.');
  }
}
