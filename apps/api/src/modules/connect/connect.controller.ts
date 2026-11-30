import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  OrderSource,
  PaymentMethod,
  Prisma,
  ReturnInspectionStatus,
} from '@biznex/database';
import { normalizeBdPhone } from '@biznex/shared';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import {
  ConnectedWebsiteContext,
  WebsiteApiKeyGuard,
} from './connect.guard';
import {
  ConnectAbandonedDto,
  ConnectIngestOrderDto,
  ConnectReturnRequestDto,
} from './connect.dto';
import {
  parseShopifyOrderPayload,
  parseWooCommerceOrderPayload,
} from './storefront.adapters';

type RequestWithSite = Request & { websiteContext: ConnectedWebsiteContext };

@ApiTags('Website Connector Public API')
@ApiHeader({ name: 'X-Biznex-Api-Key', required: true })
@UseGuards(WebsiteApiKeyGuard)
@Controller('connect')
export class ConnectController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
  ) {}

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
      items: dto.items.map((i) => ({
        sku: i.externalSku,
        title: i.title,
        quantity: i.quantity,
        unitPriceBdt: i.unitPriceBdt,
        variantLabel: i.variantLabel,
        mtoSpec: i.mtoSpec,
      })),
      deliveryChargeBdt: dto.deliveryChargeBdt ?? 0,
      discountBdt: dto.discountBdt ?? 0,
      paymentMethod: Object.values(PaymentMethod).includes(method)
        ? method
        : PaymentMethod.COD,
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
    const skuList = (skusRaw || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        businessId: ctx.businessId,
        isActive: true,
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
        let available = 0;
        if (v.product.sourcingMode === 'SERVICE') {
          available = 999999;
        } else if (v.product.isBundle && v.bundleComponents.length > 0) {
          available = Math.min(
            ...v.bundleComponents.map((c) => {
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
        } else {
          const onHand = v.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
          const alloc = v.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
          available = Math.max(0, onHand - alloc);
        }
        return {
          sku: v.sku,
          quantityAvailable: available,
          inStock: available > 0,
        };
      }),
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

    const { order, deduplicated } = await this.ordersService.createOrderInternal({
      organizationId: ctx.organizationId,
      businessId: ctx.businessId,
      source: OrderSource.WEBSITE,
      ...normalized,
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

    const { order, deduplicated } = await this.ordersService.createOrderInternal({
      organizationId: ctx.organizationId,
      businessId: ctx.businessId,
      source: OrderSource.WEBSITE,
      ...normalized,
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
