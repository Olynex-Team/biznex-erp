import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  OrderSource,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReturnInspectionStatus,
} from '@biznex/database';
import { normalizeBdPhone, poishaToBdt } from '@biznex/shared';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CouponsService } from '../coupons/coupons.service';
import { CouriersService } from '../couriers/couriers.service';
import { OrdersService } from '../orders/orders.service';
import {
  ConnectedWebsiteContext,
  WebsiteApiKeyGuard,
} from './connect.guard';
import {
  ConnectAbandonedDto,
  ConnectFraudCheckDto,
  ConnectIngestOrderDto,
  ConnectReturnRequestDto,
  ConnectValidateCouponDto,
} from './connect.dto';
import {
  parseShopifyOrderPayload,
  parseWooCommerceOrderPayload,
} from './storefront.adapters';

type RequestWithSite = Request & { websiteContext: ConnectedWebsiteContext };

interface VariantWithStockInput {
  stockLevels: Array<{ quantityOnHand: number; quantityAllocated: number }>;
  bundleComponents: Array<{
    quantity: number;
    componentVariant: {
      stockLevels: Array<{ quantityOnHand: number; quantityAllocated: number }>;
    };
  }>;
}

function computeSellableStock(
  product: { isBundle: boolean; sourcingMode: string },
  variant: VariantWithStockInput,
): number {
  if (product.sourcingMode === 'SERVICE') {
    return 999999;
  }
  if (product.isBundle && variant.bundleComponents.length > 0) {
    return Math.min(
      ...variant.bundleComponents.map((c) => {
        const onHand = c.componentVariant.stockLevels.reduce(
          (s, l) => s + l.quantityOnHand,
          0,
        );
        const alloc = c.componentVariant.stockLevels.reduce(
          (s, l) => s + l.quantityAllocated,
          0,
        );
        return Math.floor(Math.max(0, onHand - alloc) / Math.max(1, c.quantity));
      }),
    );
  }
  const onHand = variant.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
  const alloc = variant.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
  return Math.max(0, onHand - alloc);
}

@ApiTags('Website Connector Public API')
@ApiHeader({ name: 'X-Biznex-Api-Key', required: true })
@UseGuards(WebsiteApiKeyGuard)
@Controller('connect')
export class ConnectController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly couponsService: CouponsService,
    private readonly couriersService: CouriersService,
  ) {}

  /**
   * P1: Resolve storefront external SKUs / product slugs via ExternalSkuMapping table
   * (case-insensitive matching so "khamari-smart-weeder" maps seamlessly to "KHM-NIRANI-STD").
   */
  private async resolveExternalSkuMap(
    organizationId: string,
    businessId: string,
    rawSkus: string[],
  ): Promise<Map<string, { variantId: string; sku: string }>> {
    const cleaned = [...new Set(rawSkus.map((s) => s.trim()).filter(Boolean))];
    if (cleaned.length === 0) return new Map();

    const candidates = [
      ...new Set(cleaned.flatMap((s) => [s, s.toLowerCase(), s.toUpperCase()])),
    ];

    const mappings = await this.prisma.client.externalSkuMapping.findMany({
      where: {
        organizationId,
        businessId,
        externalSku: { in: candidates },
      },
      include: {
        variant: { select: { id: true, sku: true } },
      },
    });

    const map = new Map<string, { variantId: string; sku: string }>();
    for (const m of mappings) {
      map.set(m.externalSku.toLowerCase(), {
        variantId: m.variant.id,
        sku: m.variant.sku,
      });
    }
    return map;
  }

  @Post('orders')
  @ApiOperation({
    summary:
      'Ingest an online storefront order (idempotent by externalOrderId, SKU-mapped, with fraud & duplicate checks)',
  })
  async ingestOrder(
    @Req() req: RequestWithSite,
    @Body() dto: ConnectIngestOrderDto,
  ) {
    const ctx = req.websiteContext;
    const method = (dto.paymentMethod || 'COD').toUpperCase() as PaymentMethod;
    const payStatus = dto.paymentStatus
      ? (dto.paymentStatus.toUpperCase() as PaymentStatus)
      : undefined;

    const skuMap = await this.resolveExternalSkuMap(
      ctx.organizationId,
      ctx.businessId,
      dto.items.map((i) => i.externalSku),
    );

    const { order, deduplicated } = await this.ordersService.createOrderInternal({
      organizationId: ctx.organizationId,
      businessId: ctx.businessId,
      externalOrderId: dto.externalOrderId,
      source:
        dto.source === 'LANDING_PAGE'
          ? OrderSource.LANDING_PAGE
          : OrderSource.WEBSITE,
      customerName: dto.customer.name,
      customerPhone: dto.customer.phone,
      customerAddress: dto.customer.address,
      district: dto.customer.district,
      upazila: dto.customer.upazila,
      customerIp: dto.customerIp || req.ip,
      customerNote: dto.note,
      items: dto.items.map((i) => {
        const mapped = skuMap.get(i.externalSku.trim().toLowerCase());
        return {
          variantId: mapped?.variantId,
          sku: mapped?.sku ?? i.externalSku,
          title: i.title,
          quantity: i.quantity,
          unitPriceBdt: i.unitPriceBdt,
          variantLabel: i.variantLabel,
          mtoSpec: i.mtoSpec,
        };
      }),
      deliveryChargeBdt: dto.deliveryChargeBdt ?? 0,
      discountBdt: dto.discountBdt ?? 0,
      paymentMethod: Object.values(PaymentMethod).includes(method)
        ? method
        : PaymentMethod.COD,
      paymentStatus:
        payStatus && Object.values(PaymentStatus).includes(payStatus)
          ? payStatus
          : undefined,
      transactionId: dto.transactionId,
      couponCode: dto.couponCode,
      parcelWeightGrams: dto.parcelWeightGrams,
      advancePaidBdt: dto.advancePaidBdt ?? 0,
      attribution: dto.attribution,
    });

    return {
      accepted: true,
      deduplicated,
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fraudStatus: order.fraudStatus,
    };
  }

  @Post('abandoned')
  @ApiOperation({ summary: 'Capture incomplete website checkout for moderator follow-up recovery' })
  async ingestAbandoned(
    @Req() req: RequestWithSite,
    @Body() dto: ConnectAbandonedDto,
  ) {
    const ctx = req.websiteContext;
    const normalizedPhone =
      normalizeBdPhone(dto.phone) || dto.phone.replace(/[^\d]/g, '');

    await this.prisma.client.abandonedCheckout.upsert({
      where: {
        businessId_externalSessionId: {
          businessId: ctx.businessId,
          externalSessionId: dto.externalSessionId,
        },
      },
      update: {
        customerName: dto.customerName ?? null,
        phone: dto.phone,
        normalizedPhone,
        address: dto.address ?? null,
        itemsJson: dto.items as unknown as Prisma.InputJsonValue,
        landingPage: dto.landingPage ?? null,
        utmCampaign: dto.utmCampaign ?? null,
      },
      create: {
        organizationId: ctx.organizationId,
        businessId: ctx.businessId,
        externalSessionId: dto.externalSessionId,
        customerName: dto.customerName ?? null,
        phone: dto.phone,
        normalizedPhone,
        address: dto.address ?? null,
        itemsJson: dto.items as unknown as Prisma.InputJsonValue,
        landingPage: dto.landingPage ?? null,
        utmCampaign: dto.utmCampaign ?? null,
      },
    });

    return { accepted: true };
  }

  @Get('catalog/stock')
  @ApiOperation({ summary: 'Query live sellable stock per SKU (including Virtual Bundle explosion)' })
  async getStock(
    @Req() req: RequestWithSite,
    @Query('skus') skusRaw?: string,
  ) {
    const ctx = req.websiteContext;
    const rawRequested = (skusRaw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const skuMap = await this.resolveExternalSkuMap(
      ctx.organizationId,
      ctx.businessId,
      rawRequested,
    );

    const canonicalSkuSet = new Set<string>();
    const requestedExternalByVariantId = new Map<string, string[]>();
    for (const raw of rawRequested) {
      const mapped = skuMap.get(raw.toLowerCase());
      if (mapped) {
        canonicalSkuSet.add(mapped.sku);
        const list = requestedExternalByVariantId.get(mapped.variantId) || [];
        list.push(raw);
        requestedExternalByVariantId.set(mapped.variantId, list);
      } else {
        canonicalSkuSet.add(raw.toUpperCase());
      }
    }
    const skuList = Array.from(canonicalSkuSet);

    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        businessId: ctx.businessId,
        isActive: true,
        product: { isActive: true, isSellableOnline: true },
        ...(skuList.length > 0 ? { sku: { in: skuList } } : {}),
      },
      include: {
        product: { select: { isBundle: true, sourcingMode: true } },
        stockLevels: { select: { quantityOnHand: true, quantityAllocated: true } },
        bundleComponents: {
          include: {
            componentVariant: {
              include: {
                stockLevels: {
                  select: { quantityOnHand: true, quantityAllocated: true },
                },
              },
            },
          },
        },
      },
      take: 200,
    });

    return {
      businessId: ctx.businessId,
      items: variants.map((v) => {
        const available = computeSellableStock(v.product, v);
        const mappedExternalSkus = requestedExternalByVariantId.get(v.id) ?? [];
        return {
          sku: v.sku,
          externalSkus: mappedExternalSkus,
          quantityAvailable: available,
          inStock: available > 0,
        };
      }),
    };
  }

  @Get('catalog/products')
  @ApiOperation({
    summary:
      'Fetch active storefront catalog products with variants, pricing, shipping tiers, and live stock',
  })
  async getCatalogProducts(
    @Req() req: RequestWithSite,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('collection') collection?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const ctx = req.websiteContext;
    const limit = Math.min(200, Math.max(1, Number(limitRaw || 100)));

    const products = await this.prisma.client.product.findMany({
      where: {
        organizationId: ctx.organizationId,
        businessId: ctx.businessId,
        isActive: true,
        isSellableOnline: true,
        ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
        ...(collection ? { collections: { has: collection } } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { slug: { contains: search, mode: 'insensitive' } },
                {
                  variants: {
                    some: {
                      isActive: true,
                      sku: { contains: search, mode: 'insensitive' },
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        variants: {
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
          include: {
            stockLevels: {
              select: { quantityOnHand: true, quantityAllocated: true },
            },
            bundleComponents: {
              include: {
                componentVariant: {
                  include: {
                    stockLevels: {
                      select: { quantityOnHand: true, quantityAllocated: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });

    return {
      businessId: ctx.businessId,
      count: products.length,
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        category: p.category,
        description: p.description,
        imageUrl: p.imageUrl,
        galleryUrls: p.galleryUrls,
        collections: p.collections,
        tags: p.tags,
        deliveryRates: p.deliveryRates,
        packageTiers: p.packageTiers,
        optionDefinitions: p.optionDefinitions,
        sourcingMode: p.sourcingMode,
        isBundle: p.isBundle,
        variants: p.variants.map((v) => {
          const quantityAvailable = computeSellableStock(p, v);
          return {
            id: v.id,
            sku: v.sku,
            barcode: v.barcode,
            variantName: v.variantName,
            attributes: v.attributes,
            retailPriceBdt: poishaToBdt(v.retailPricePoisha),
            compareAtPriceBdt: v.compareAtPricePoisha
              ? poishaToBdt(v.compareAtPricePoisha)
              : null,
            weightGrams: v.weightGrams,
            quantityAvailable,
            inStock: quantityAvailable > 0,
          };
        }),
      })),
    };
  }

  @Post('fraud/check')
  @ApiOperation({
    summary:
      'Run cached or live BDCourier + cross-brand blacklist fraud check for a customer phone',
  })
  async checkFraud(
    @Req() req: RequestWithSite,
    @Body() dto: ConnectFraudCheckDto,
  ) {
    const ctx = req.websiteContext;
    return this.couriersService.checkCustomerFraudForOrganization(
      ctx.organizationId,
      ctx.businessId,
      dto.phone,
      Boolean(dto.forceRefresh),
    );
  }

  @Post('coupons/validate')
  @ApiOperation({
    summary: 'Validate a promotional coupon code against ERP rules before checkout',
  })
  async validateCoupon(
    @Req() req: RequestWithSite,
    @Body() dto: ConnectValidateCouponDto,
  ) {
    const ctx = req.websiteContext;
    return this.couponsService.validateCoupon(ctx.organizationId, ctx.businessId, dto);
  }

  @Get('orders/:ref/track')
  @ApiOperation({
    summary: 'Track live order lifecycle & courier consignment by orderNumber or externalOrderId',
  })
  async trackOrder(
    @Req() req: RequestWithSite,
    @Param('ref') refRaw: string,
  ) {
    const ctx = req.websiteContext;
    const ref = refRaw.trim();
    const order = await this.prisma.client.order.findFirst({
      where: {
        organizationId: ctx.organizationId,
        businessId: ctx.businessId,
        OR: [{ orderNumber: ref }, { externalOrderId: ref }],
      },
      include: {
        items: {
          select: {
            sku: true,
            title: true,
            variantLabel: true,
            quantity: true,
            unitPricePoisha: true,
            lineTotalPoisha: true,
          },
        },
        shipment: {
          select: {
            provider: true,
            consignmentId: true,
            trackingCode: true,
            trackingUrl: true,
            status: true,
            providerStatus: true,
            dispatchedAt: true,
            deliveredAt: true,
            lastSyncedAt: true,
          },
        },
      },
    });
    if (!order) {
      throw new NotFoundException(`Order "${ref}" not found for this business.`);
    }

    return {
      orderNumber: order.orderNumber,
      externalOrderId: order.externalOrderId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      totalBdt: poishaToBdt(order.totalPoisha),
      deliveryChargeBdt: poishaToBdt(order.deliveryChargePoisha),
      discountBdt: poishaToBdt(order.discountPoisha),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      items: order.items.map((item) => ({
        sku: item.sku,
        title: item.title,
        variantLabel: item.variantLabel,
        quantity: item.quantity,
        unitPriceBdt: poishaToBdt(item.unitPricePoisha),
        lineTotalBdt: poishaToBdt(item.lineTotalPoisha),
      })),
      shipment: order.shipment,
    };
  }

  @Post('returns')
  @ApiOperation({
    summary:
      'Submit a customer-initiated return/exchange request from a connected storefront (queues Gated Return Inspection)',
  })
  async submitReturn(
    @Req() req: RequestWithSite,
    @Body() dto: ConnectReturnRequestDto,
  ) {
    const ctx = req.websiteContext;
    const ref = dto.orderReference.trim();

    const order = await this.prisma.client.order.findFirst({
      where: {
        organizationId: ctx.organizationId,
        businessId: ctx.businessId,
        OR: [{ orderNumber: ref }, { externalOrderId: ref }],
      },
      include: { returnInspections: { where: { status: ReturnInspectionStatus.PENDING_INSPECTION } } },
    });
    if (!order) {
      throw new NotFoundException(`Order "${ref}" not found for this business.`);
    }

    await this.prisma.client.orderNote.create({
      data: {
        orderId: order.id,
        callTag: 'RETURN_REQUEST',
        content: `Storefront return request: ${dto.reason.trim()}`,
      },
    });

    if (order.returnInspections.length > 0) {
      return {
        accepted: true,
        deduplicated: true,
        orderNumber: order.orderNumber,
        inspectionId: order.returnInspections[0]!.id,
      };
    }

    const inspection = await this.prisma.client.returnInspection.create({
      data: {
        organizationId: ctx.organizationId,
        businessId: ctx.businessId,
        orderId: order.id,
        status: ReturnInspectionStatus.PENDING_INSPECTION,
        inspectionNote: `Customer return request: ${dto.reason.trim()}`,
      },
    });

    return {
      accepted: true,
      deduplicated: false,
      orderNumber: order.orderNumber,
      inspectionId: inspection.id,
    };
  }

  @Post('woocommerce/orders')
  @ApiOperation({
    summary:
      'Native WooCommerce Webhook Adapter (order.created / order.updated — authenticate with X-Biznex-Api-Key or ?apiKey=...)',
  })
  async ingestWooCommerceOrder(
    @Req() req: RequestWithSite,
    @Body() payload: Record<string, unknown>,
  ) {
    // WooCommerce sends a small webhook_id ping on initial setup
    if (payload && 'webhook_id' in payload && !('line_items' in payload)) {
      return { accepted: true, ping: true };
    }
    if (!payload || typeof payload !== 'object') {
      throw new BadRequestException('Invalid WooCommerce webhook payload.');
    }

    const ctx = req.websiteContext;
    const normalized = parseWooCommerceOrderPayload(payload);
    const skuMap = await this.resolveExternalSkuMap(
      ctx.organizationId,
      ctx.businessId,
      normalized.items.map((i) => i.sku),
    );

    const { order, deduplicated } = await this.ordersService.createOrderInternal({
      organizationId: ctx.organizationId,
      businessId: ctx.businessId,
      source: OrderSource.WEBSITE,
      ...normalized,
      items: normalized.items.map((i) => {
        const mapped = skuMap.get(i.sku.trim().toLowerCase());
        return {
          ...i,
          variantId: mapped?.variantId,
          sku: mapped?.sku ?? i.sku,
        };
      }),
    });

    return {
      accepted: true,
      platform: 'WOOCOMMERCE',
      deduplicated,
      orderId: order.id,
      orderNumber: order.orderNumber,
    };
  }

  @Post('shopify/orders')
  @ApiOperation({
    summary:
      'Native Shopify Webhook Adapter (orders/create — authenticate with X-Biznex-Api-Key or ?apiKey=...)',
  })
  async ingestShopifyOrder(
    @Req() req: RequestWithSite,
    @Body() payload: Record<string, unknown>,
  ) {
    if (!payload || typeof payload !== 'object') {
      throw new BadRequestException('Invalid Shopify webhook payload.');
    }

    const ctx = req.websiteContext;
    const normalized = parseShopifyOrderPayload(payload);
    const skuMap = await this.resolveExternalSkuMap(
      ctx.organizationId,
      ctx.businessId,
      normalized.items.map((i) => i.sku),
    );

    const { order, deduplicated } = await this.ordersService.createOrderInternal({
      organizationId: ctx.organizationId,
      businessId: ctx.businessId,
      source: OrderSource.WEBSITE,
      ...normalized,
      items: normalized.items.map((i) => {
        const mapped = skuMap.get(i.sku.trim().toLowerCase());
        return {
          ...i,
          variantId: mapped?.variantId,
          sku: mapped?.sku ?? i.sku,
        };
      }),
    });

    return {
      accepted: true,
      platform: 'SHOPIFY',
      deduplicated,
      orderId: order.id,
      orderNumber: order.orderNumber,
    };
  }
}
