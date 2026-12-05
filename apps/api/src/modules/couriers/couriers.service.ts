import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CourierProvider,
  FraudRiskStatus,
  IntegrationProvider,
  JournalSourceType,
  OrderStatus,
  Prisma,
  ReturnInspectionStatus,
  ShipmentStatus,
  StockMovementType,
} from '@biznex/database';
import {
  applyBasisPoints,
  BalancedJournalLineInput,
  bdtToPoisha,
  calculateParcelWeightGrams,
  calculateScaledCostPoisha,
  computeCodSettlementMath,
  hasPermission,
  normalizeBdPhone,
  parseOperationalSettings,
  poishaToBdt,
  toStoredQty,
  UserRole,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CredentialVaultService } from '../../common/crypto/credential-vault.service';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { OrdersService } from '../orders/orders.service';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  bookWithPathao,
  bookWithRedx,
  bookWithSteadfast,
  checkPathaoLiveStatus,
  checkRedxLiveStatus,
  checkSteadfastLiveStatus,
  normalizeCourierStatus,
  queryBDCourierFraud,
} from './providers.adapter';
import {
  BulkDispatchOrdersDto,
  CompleteReturnInspectionDto,
  ConfirmAndDispatchOrderDto,
  DispatchOrderDto,
  ImportCodCsvDto,
  SettleCodPayoutDto,
} from './couriers.dto';
import { parseCodPayoutCsv } from './cod-csv.util';
import { verifyCourierWebhookAuth } from './courier-webhook-auth.util';

const TERMINAL_SHIPMENT_STATES: ShipmentStatus[] = [
  ShipmentStatus.DELIVERED,
  ShipmentStatus.RETURNED,
  ShipmentStatus.CANCELLED,
];

@Injectable()
export class CouriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vault: CredentialVaultService,
    private readonly ordersService: OrdersService,
    private readonly inventory: InventoryService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
  ) {}

  private async getDecryptedProviderSecrets(
    organizationId: string,
    businessId: string,
    provider: IntegrationProvider,
  ): Promise<Record<string, string> | null> {
    const cred = await this.prisma.client.integrationCredential.findFirst({
      where: { organizationId, businessId, provider, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });
    if (!cred) return null;
    return this.vault.decryptJson<Record<string, string>>({
      ciphertext: cred.encryptedPayload,
      iv: cred.iv,
      authTag: cred.authTag,
    });
  }

  async listShipments(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.shipment.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL'
          ? { status: status as ShipmentStatus }
          : {}),
      },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            customerName: true,
            customerPhone: true,
            customerAddress: true,
            totalPoisha: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  /**
   * Books consignment with Steadfast, Pathao, RedX, or Manual Rider.
   * Uses atomic booking lock and executes external courier HTTP strictly outside DB transactions.
   */
  async dispatchOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: DispatchOrderDto,
  ) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId, businessId },
      include: {
        items: {
          include: { variant: { select: { weightGrams: true } } },
        },
        shipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found.');

    if (order.shipment?.consignmentId && order.shipment.status !== 'CANCELLED') {
      throw new ConflictException(
        `Order ${order.orderNumber} is already booked (${order.shipment.provider}: ${order.shipment.trackingCode}).`,
      );
    }

    // Acquire atomic bookingInProgress lock (prevent double courier dispatch)
    const staleCutoff = new Date(Date.now() - 2 * 60 * 1000);
    if (
      order.shipment?.bookingInProgress &&
      order.shipment.bookingLockedAt &&
      order.shipment.bookingLockedAt > staleCutoff
    ) {
      throw new ConflictException('Courier booking is already in progress for this order.');
    }

    const provider = dto.provider as CourierProvider;
    const lockRecord = await this.prisma.client.shipment.upsert({
      where: { orderId: order.id },
      update: {
        provider,
        bookingInProgress: true,
        bookingLockedAt: new Date(),
        lastError: null,
      },
      create: {
        organizationId: user.organizationId,
        businessId,
        orderId: order.id,
        provider,
        status: ShipmentStatus.PENDING_BOOKING,
        codAmountPoisha: order.codAmountPoisha,
        bookingInProgress: true,
        bookingLockedAt: new Date(),
      },
    });

    try {
      let consignmentId = order.orderNumber;
      let trackingCode = order.orderNumber;
      let trackingUrl: string | undefined;
      let providerStatus = 'dispatched';
      let deliveryFeeBdt = dto.estimatedDeliveryFeeBdt ?? 0;
      let rawResponse: Record<string, unknown> = { mode: 'MANUAL' };

      if (provider !== CourierProvider.MANUAL) {
        const secrets = await this.getDecryptedProviderSecrets(
          user.organizationId,
          businessId,
          provider as unknown as IntegrationProvider,
        );
        if (!secrets) {
          throw new BadRequestException(
            `${provider} credentials are not configured yet. Save them in Business Settings → Courier Vault first.`,
          );
        }

        const totalWeightGrams =
          order.parcelWeightGrams && order.parcelWeightGrams > 0
            ? order.parcelWeightGrams
            : calculateParcelWeightGrams(
                order.items.map((i) => ({
                  weightGrams: i.variant?.weightGrams ?? null,
                  quantity: i.quantity,
                })),
              );
        const weightKg = Math.max(0.5, Math.round((totalWeightGrams / 1000) * 100) / 100);

        const geoParts = [order.upazila, order.district]
          .filter((p): p is string => Boolean(p && p.trim()))
          .filter((p) => !order.customerAddress.toLowerCase().includes(p.toLowerCase()));
        const fullAddress =
          geoParts.length > 0
            ? `${order.customerAddress}, ${geoParts.join(', ')}`
            : order.customerAddress;

        const bookingPayload = {
          invoice: order.orderNumber,
          recipientName: order.customerName,
          recipientPhone: order.normalizedPhone,
          recipientAddress: fullAddress,
          codAmountBdt: poishaToBdt(order.codAmountPoisha),
          note: dto.note || order.customerNote || undefined,
          itemDescription: order.items
            .map((i) => `${i.title} x${i.quantity}`)
            .join(', '),
          weightKg,
        };

        const booked =
          provider === CourierProvider.STEADFAST
            ? await bookWithSteadfast(secrets, bookingPayload)
            : provider === CourierProvider.PATHAO
              ? await bookWithPathao(secrets, bookingPayload)
              : await bookWithRedx(secrets, bookingPayload);

        consignmentId = booked.consignmentId;
        trackingCode = booked.trackingCode;
        trackingUrl = booked.trackingUrl;
        providerStatus = booked.providerStatus;
        deliveryFeeBdt =
          booked.deliveryFeeBdt > 0
            ? booked.deliveryFeeBdt
            : dto.estimatedDeliveryFeeBdt ?? 0;
        rawResponse = booked.raw;
      }

      const deliveryFeePoisha = bdtToPoisha(deliveryFeeBdt);
      const codFeeBps =
        dto.codFeeBps ?? (provider === CourierProvider.MANUAL ? 0 : 100);
      const codFeePoisha = applyBasisPoints(order.codAmountPoisha, codFeeBps);
      const netReceivablePoisha =
        order.codAmountPoisha > deliveryFeePoisha + codFeePoisha
          ? order.codAmountPoisha - deliveryFeePoisha - codFeePoisha
          : 0n;

      const shipment = await this.prisma.client.shipment.update({
        where: { id: lockRecord.id },
        data: {
          consignmentId,
          trackingCode,
          trackingUrl: trackingUrl ?? null,
          providerStatus,
          status: ShipmentStatus.BOOKED,
          codAmountPoisha: order.codAmountPoisha,
          deliveryFeePoisha,
          codFeePoisha,
          netReceivablePoisha,
          bookingInProgress: false,
          dispatchedAt: new Date(),
          lastSyncedAt: new Date(),
          rawBookingResponse: rawResponse as Prisma.InputJsonValue,
        },
      });

      // Transition order to DISPATCHED (executes physical stock-out & batch COGS lock)
      await this.ordersService.updateStatus(
        user,
        user.organizationId,
        businessId,
        order.id,
        {
          status: OrderStatus.DISPATCHED as unknown as never,
          note: `Booked via ${provider} (${trackingCode})`,
        },
      );

      void this.webhooks.broadcast(
        user.organizationId,
        businessId,
        'order.dispatched',
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          externalOrderId: order.externalOrderId,
          status: OrderStatus.DISPATCHED,
          courierProvider: provider,
          consignmentId,
          trackingCode,
          trackingUrl: trackingUrl ?? null,
        },
      );

      return shipment;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await this.prisma.client.shipment.update({
        where: { id: lockRecord.id },
        data: { bookingInProgress: false, lastError: msg },
      });
      throw new BadRequestException(msg);
    }
  }

  /**
   * Live courier status sync (Steadfast API supported directly; safe terminal state protection).
   */
  async syncShipmentStatus(
    user: AuthenticatedUser,
    businessId: string,
    shipmentId: string,
  ) {
    const shipment = await this.prisma.client.shipment.findFirst({
      where: { id: shipmentId, organizationId: user.organizationId, businessId },
    });
    if (!shipment || !shipment.consignmentId) {
      throw new NotFoundException('Booked shipment not found.');
    }
    if (TERMINAL_SHIPMENT_STATES.includes(shipment.status)) {
      return { shipment, skipped: true, reason: 'Already in terminal state' };
    }

    if (shipment.provider === CourierProvider.STEADFAST) {
      const secrets = await this.getDecryptedProviderSecrets(
        user.organizationId,
        businessId,
        IntegrationProvider.STEADFAST,
      );
      if (!secrets) {
        throw new BadRequestException('Steadfast credentials missing from vault.');
      }

      const live = await checkSteadfastLiveStatus(secrets, shipment.consignmentId);
      return this.applyNormalizedShipmentTransition(
        user,
        shipment.id,
        live.providerStatus,
        live.normalizedStatus as ShipmentStatus,
      );
    }

    if (shipment.provider === CourierProvider.PATHAO) {
      const secrets = await this.getDecryptedProviderSecrets(
        user.organizationId,
        businessId,
        IntegrationProvider.PATHAO,
      );
      if (!secrets) {
        throw new BadRequestException('Pathao credentials missing from vault.');
      }
      const live = await checkPathaoLiveStatus(secrets, shipment.consignmentId);
      return this.applyNormalizedShipmentTransition(
        user,
        shipment.id,
        live.providerStatus,
        live.normalizedStatus as ShipmentStatus,
      );
    }

    if (shipment.provider === CourierProvider.REDX) {
      const secrets = await this.getDecryptedProviderSecrets(
        user.organizationId,
        businessId,
        IntegrationProvider.REDX,
      );
      if (!secrets) {
        throw new BadRequestException('RedX credentials missing from vault.');
      }
      const live = await checkRedxLiveStatus(secrets, shipment.consignmentId);
      return this.applyNormalizedShipmentTransition(
        user,
        shipment.id,
        live.providerStatus,
        live.normalizedStatus as ShipmentStatus,
      );
    }

    return {
      shipment,
      skipped: true,
      reason: `Manual rider status updates apply to ${shipment.provider}.`,
    };
  }

  /**
   * Authenticated Idempotent Webhook Receiver for Steadfast, Pathao & RedX.
   */
  async handleWebhook(
    providerRaw: string,
    businessId: string,
    payload: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined> = {},
  ) {
    const provider = providerRaw.toUpperCase() as CourierProvider;
    const consignmentId = String(
      payload.consignment_id || payload.tracking_id || payload.invoice || '',
    );
    const rawStatus = String(
      payload.status || payload.delivery_status || payload.order_status || '',
    );

    const business = await this.prisma.client.business.findUnique({
      where: { id: businessId },
      select: { id: true, organizationId: true },
    });
    if (!business) throw new NotFoundException('Unknown businessId.');

    // Verify per-business courier webhook secret (or global COURIER_WEBHOOK_SECRET) — fail-closed
    const providerSecrets =
      provider === CourierProvider.STEADFAST ||
      provider === CourierProvider.PATHAO ||
      provider === CourierProvider.REDX
        ? await this.getDecryptedProviderSecrets(
            business.organizationId,
            business.id,
            provider as unknown as IntegrationProvider,
          )
        : null;

    const authCheck = verifyCourierWebhookAuth({
      headers,
      expectedSecrets: [
        providerSecrets?.webhookSecret,
        providerSecrets?.secretKey,
        providerSecrets?.apiSecret,
        process.env.COURIER_WEBHOOK_SECRET,
      ],
    });
    if (!authCheck.valid) {
      throw new UnauthorizedException(
        authCheck.reason || 'Unauthorized courier webhook request.',
      );
    }

    const eventId = String(
      payload.event_id ||
        `${provider}:${businessId}:${consignmentId}:${rawStatus}:${payload.updated_at || new Date().toISOString().slice(0, 16)}`,
    );

    const existingLog = await this.prisma.client.courierWebhookLog.findUnique({
      where: { eventId },
    });
    if (existingLog) {
      return { ok: true, deduplicated: true };
    }

    await this.prisma.client.courierWebhookLog.create({
      data: {
        organizationId: business.organizationId,
        businessId: business.id,
        provider,
        eventId,
        consignmentId: consignmentId || null,
        payloadJson: payload as Prisma.InputJsonValue,
      },
    });

    if (!consignmentId) return { ok: true, matched: false };

    const shipment = await this.prisma.client.shipment.findFirst({
      where: {
        organizationId: business.organizationId,
        businessId,
        OR: [{ consignmentId }, { trackingCode: consignmentId }],
      },
    });
    if (!shipment) return { ok: true, matched: false };

    const normalized = normalizeCourierStatus(rawStatus) as ShipmentStatus;
    await this.applyNormalizedShipmentTransition(
      null,
      shipment.id,
      rawStatus,
      normalized,
    );

    return { ok: true, matched: true, shipmentId: shipment.id, status: normalized };
  }

  private async applyNormalizedShipmentTransition(
    user: AuthenticatedUser | null,
    shipmentId: string,
    providerStatus: string,
    nextStatus: ShipmentStatus,
  ) {
    const shipment = await this.prisma.client.shipment.findUniqueOrThrow({
      where: { id: shipmentId },
    });

    // Terminal-state protection: stale webhooks cannot regress DELIVERED/RETURNED/CANCELLED
    if (TERMINAL_SHIPMENT_STATES.includes(shipment.status)) {
      return { shipment, skipped: true };
    }

    const now = new Date();
    const updated = await this.prisma.client.shipment.update({
      where: { id: shipment.id },
      data: {
        providerStatus,
        status: nextStatus,
        lastSyncedAt: now,
        ...(nextStatus === ShipmentStatus.DELIVERED ? { deliveredAt: now } : {}),
        ...(nextStatus === ShipmentStatus.RETURNED ? { returnedAt: now } : {}),
      },
    });

    if (nextStatus === ShipmentStatus.DELIVERED) {
      await this.ordersService.updateStatus(
        user,
        shipment.organizationId,
        shipment.businessId,
        shipment.orderId,
        {
          status: OrderStatus.DELIVERED as unknown as never,
          deliveryFeeBdt: poishaToBdt(shipment.deliveryFeePoisha),
          codFeeBdt: poishaToBdt(shipment.codFeePoisha),
          note: `Auto-marked DELIVERED via ${shipment.provider}`,
        },
      );
    } else if (nextStatus === ShipmentStatus.PARTIAL_DELIVERED) {
      await this.ordersService.updateStatus(
        user,
        shipment.organizationId,
        shipment.businessId,
        shipment.orderId,
        {
          status: OrderStatus.PARTIAL_DELIVERED as unknown as never,
          deliveryFeeBdt: poishaToBdt(shipment.deliveryFeePoisha),
          codFeeBdt: poishaToBdt(shipment.codFeePoisha),
          note: `Auto-marked PARTIAL_DELIVERED via ${shipment.provider}`,
        },
      );
    } else if (nextStatus === ShipmentStatus.RETURNED) {
      await this.ordersService.updateStatus(
        user,
        shipment.organizationId,
        shipment.businessId,
        shipment.orderId,
        {
          status: OrderStatus.RETURNED as unknown as never,
          returnFeeBdt: poishaToBdt(shipment.deliveryFeePoisha),
          note: `Auto-marked RETURNED via ${shipment.provider} (awaiting warehouse inspection)`,
        },
      );
    }

    return { shipment: updated, skipped: false };
  }

  /**
   * BDCourier Live Cross-Courier Fraud Check (cached 24h per phone across organization).
   */
  async checkCustomerFraud(
    user: AuthenticatedUser,
    businessId: string,
    rawPhone: string,
    forceRefresh = false,
  ) {
    return this.checkCustomerFraudForOrganization(
      user.organizationId,
      businessId,
      rawPhone,
      forceRefresh,
    );
  }

  async checkCustomerFraudForOrganization(
    organizationId: string,
    businessId: string,
    rawPhone: string,
    forceRefresh = false,
  ) {
    const normalizedPhone = normalizeBdPhone(rawPhone);
    if (!normalizedPhone) {
      throw new BadRequestException('Invalid Bangladesh phone number.');
    }

    const [blacklistMatches, cached] = await Promise.all([
      this.prisma.client.fraudBlacklistEntry.findMany({
        where: {
          organizationId,
          normalizedPhone,
          isActive: true,
        },
        include: { business: { select: { id: true, name: true } } },
      }),
      this.prisma.client.fraudScoreCache.findUnique({
        where: {
          organizationId_normalizedPhone: {
            organizationId,
            normalizedPhone,
          },
        },
      }),
    ]);

    const cacheFresh =
      cached &&
      !forceRefresh &&
      Date.now() - cached.checkedAt.getTime() < 24 * 60 * 60 * 1000;

    let score = cached;
    let providerNote: string | null = null;

    if (!cacheFresh) {
      const secrets = await this.getDecryptedProviderSecrets(
        organizationId,
        businessId,
        IntegrationProvider.BDCOURIER,
      );
      const live = await queryBDCourierFraud(secrets, normalizedPhone);
      if (live.success) {
        score = await this.prisma.client.fraudScoreCache.upsert({
          where: {
            organizationId_normalizedPhone: {
              organizationId,
              normalizedPhone,
            },
          },
          update: {
            totalParcels: live.totalParcels,
            totalDelivered: live.totalDelivered,
            totalCancelled: live.totalCancelled,
            successRatePct: live.successRatePct,
            rawCourierData: live.rawCourierData as Prisma.InputJsonValue,
            checkedAt: new Date(),
          },
          create: {
            organizationId,
            normalizedPhone,
            totalParcels: live.totalParcels,
            totalDelivered: live.totalDelivered,
            totalCancelled: live.totalCancelled,
            successRatePct: live.successRatePct,
            rawCourierData: live.rawCourierData as Prisma.InputJsonValue,
          },
        });
      } else {
        providerNote = live.error || 'BDCourier lookup unavailable';
      }
    }

    let riskStatus: FraudRiskStatus = FraudRiskStatus.SAFE;
    const directBlocked = blacklistMatches.some(
      (b) =>
        b.severity === 'BLOCKED' &&
        (b.businessId === null || b.businessId === businessId),
    );
    if (directBlocked) riskStatus = FraudRiskStatus.BLOCKED;
    else if (blacklistMatches.length > 0) riskStatus = FraudRiskStatus.WARNING;
    else if (score && score.totalParcels >= 3 && score.successRatePct !== null) {
      if (score.successRatePct < 55) riskStatus = FraudRiskStatus.RISK;
      else if (score.successRatePct < 80) riskStatus = FraudRiskStatus.WARNING;
    }

    // Update pending orders for this phone with latest score
    await this.prisma.client.order.updateMany({
      where: {
        businessId,
        normalizedPhone,
        status: { in: [OrderStatus.PENDING, OrderStatus.FOLLOW_UP] },
      },
      data: {
        fraudStatus: riskStatus,
        fraudSuccessRatePct: score?.successRatePct ?? null,
        fraudTotalParcels: score?.totalParcels ?? null,
      },
    });

    return {
      normalizedPhone,
      riskStatus,
      totalParcels: score?.totalParcels ?? 0,
      totalDelivered: score?.totalDelivered ?? 0,
      totalCancelled: score?.totalCancelled ?? 0,
      successRatePct: score?.successRatePct ?? null,
      blacklistMatches,
      providerNote,
      checkedAt: score?.checkedAt ?? null,
    };
  }

  /**
   * Gated Return Inspection Queue (never auto-restocks courier returns!).
   */
  async listReturnInspections(organizationId: string, businessId: string) {
    return this.prisma.client.returnInspection.findMany({
      where: { organizationId, businessId },
      include: {
        order: {
          include: { items: true, shipment: true },
        },
        inspectedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async completeReturnInspection(
    user: AuthenticatedUser,
    businessId: string,
    inspectionId: string,
    dto: CompleteReturnInspectionDto,
  ) {
    const inspection = await this.prisma.client.returnInspection.findFirst({
      where: { id: inspectionId, organizationId: user.organizationId, businessId },
      include: {
        order: {
          include: {
            items: {
              include: {
                variant: {
                  select: {
                    id: true,
                    quantityScale: true,
                    product: { select: { inventoryAccountCode: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!inspection) throw new NotFoundException('Return inspection record not found.');
    if (inspection.status === ReturnInspectionStatus.COMPLETED) {
      throw new ConflictException('Return inspection already completed.');
    }

    const itemById = new Map(inspection.order.items.map((i) => [i.id, i]));

    const completed = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await this.inventory.getDefaultWarehouse(
        tx,
        user.organizationId,
        businessId,
      );

      const restockByAccount = new Map<string, bigint>();
      let totalRestockCostPoisha = 0n;
      let damageCostPoisha = 0n;

      for (const dec of dto.decisions) {
        const orderItem = itemById.get(dec.orderItemId);
        if (!orderItem) continue;

        const maxReturnableQty =
          inspection.order.status === OrderStatus.PARTIAL_DELIVERED
            ? Math.max(0, orderItem.quantity - (orderItem.deliveredQuantity ?? 0))
            : orderItem.quantity;
        const totalInspectedQty =
          dec.restockableQty + dec.damagedQty + dec.wastageQty;
        if (totalInspectedQty > maxReturnableQty) {
          throw new BadRequestException(
            `Inspected qty (${totalInspectedQty}) exceeds returnable qty (${maxReturnableQty}) for SKU ${orderItem.sku}.`,
          );
        }

        const variantId = dec.variantId || orderItem.variantId;
        const unitCost = orderItem.unitCostPoisha;
        const quantityScale = orderItem.variant?.quantityScale ?? 1;
        const invAccountCode =
          orderItem.variant?.product?.inventoryAccountCode || '1220';

        if (dec.restockableQty > 0 && variantId) {
          const restockStoredQty = toStoredQty(dec.restockableQty, quantityScale);
          const lineCost = calculateScaledCostPoisha(
            unitCost,
            restockStoredQty,
            quantityScale,
          );
          totalRestockCostPoisha += lineCost;
          restockByAccount.set(
            invAccountCode,
            (restockByAccount.get(invAccountCode) ?? 0n) + lineCost,
          );

          const batchCode = `RET-${inspection.order.orderNumber}`;
          const batch = await tx.stockBatch.upsert({
            where: {
              businessId_warehouseId_variantId_batchCode: {
                businessId,
                warehouseId: warehouse.id,
                variantId,
                batchCode,
              },
            },
            update: {
              initialQuantity: { increment: restockStoredQty },
              remainingQuantity: { increment: restockStoredQty },
            },
            create: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId,
              batchCode,
              sourceType: 'RETURN',
              unitCostPoisha: unitCost,
              initialQuantity: restockStoredQty,
              remainingQuantity: restockStoredQty,
            },
          });

          const level = await tx.stockLevel.upsert({
            where: {
              warehouseId_variantId: { warehouseId: warehouse.id, variantId },
            },
            update: { quantityOnHand: { increment: restockStoredQty } },
            create: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId,
              quantityOnHand: restockStoredQty,
            },
          });

          await tx.stockMovement.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId,
              batchId: batch.id,
              movementType: StockMovementType.IN_RETURN,
              quantityDelta: restockStoredQty,
              balanceAfter: level.quantityOnHand,
              unitCostPoisha: unitCost,
              totalCostPoisha: lineCost,
              referenceType: 'RETURN_INSPECTION',
              referenceId: inspection.id,
              note: `Inspected return restocked (${inspection.order.orderNumber})`,
              createdById: user.id,
            },
          });
        }

        const lostQty = dec.damagedQty + dec.wastageQty;
        if (lostQty > 0 && variantId) {
          const lostStoredQty = toStoredQty(lostQty, quantityScale);
          const lostCost = calculateScaledCostPoisha(
            unitCost,
            lostStoredQty,
            quantityScale,
          );
          damageCostPoisha += lostCost;

          const level = await tx.stockLevel.upsert({
            where: {
              warehouseId_variantId: { warehouseId: warehouse.id, variantId },
            },
            update: { quantityDamaged: { increment: lostStoredQty } },
            create: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId,
              quantityOnHand: 0,
              quantityDamaged: lostStoredQty,
            },
          });

          await tx.stockMovement.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId,
              movementType: StockMovementType.DAMAGE_EXPIRY,
              quantityDelta: 0,
              balanceAfter: level.quantityOnHand,
              unitCostPoisha: unitCost,
              totalCostPoisha: lostCost,
              referenceType: 'RETURN_INSPECTION',
              referenceId: inspection.id,
              note: `Returned damaged/wastage x${lostQty} (${inspection.order.orderNumber})`,
              createdById: user.id,
            },
          });
        }
      }

      // Atomic Double-Entry Journal: clear 1240 Goods in Transit -> Restocked Inventory & 5200 Write-off
      const lines: BalancedJournalLineInput[] = [];
      for (const [acctCode, amt] of restockByAccount.entries()) {
        if (amt <= 0n) continue;
        lines.push({
          accountCode: acctCode,
          debitPoisha: amt,
          creditPoisha: 0n,
          description: `Restocked return (${inspection.order.orderNumber})`,
        });
      }
      if (damageCostPoisha > 0n) {
        lines.push({
          accountCode: '5200',
          debitPoisha: damageCostPoisha,
          creditPoisha: 0n,
          description: `Damaged/Wastage return write-off (${inspection.order.orderNumber})`,
        });
      }
      const totalTransitCleared = totalRestockCostPoisha + damageCostPoisha;
      if (totalTransitCleared > 0n) {
        lines.push({
          accountCode: '1240',
          debitPoisha: 0n,
          creditPoisha: totalTransitCleared,
          description: `Goods in Transit cleared on return inspection (${inspection.order.orderNumber})`,
        });
      }

      if (lines.length >= 2) {
        await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.COURIER_RETURN,
          sourceId: inspection.id,
          description: `Return Inspection ${inspection.order.orderNumber}`,
          lines,
        });
      }

      return tx.returnInspection.update({
        where: { id: inspection.id },
        data: {
          status: ReturnInspectionStatus.COMPLETED,
          inspectedById: user.id,
          inspectedAt: new Date(),
          inspectionNote: dto.inspectionNote?.trim() || null,
          decisionsJson: dto.decisions as unknown as Prisma.InputJsonValue,
        },
      });
    });

    return completed;
  }

  /**
   * COD Reconciliation & Overdue Missing Payment Alerts.
   */
  async getCodReconciliation(
    organizationId: string,
    businessId: string,
    overdueDays = 5,
  ) {
    const [unsettled, batches] = await Promise.all([
      this.prisma.client.shipment.findMany({
        where: {
          organizationId,
          businessId,
          status: ShipmentStatus.DELIVERED,
          isCodSettled: false,
          codAmountPoisha: { gt: 0n },
        },
        include: {
          order: {
            select: { orderNumber: true, customerName: true, customerPhone: true },
          },
        },
        orderBy: { deliveredAt: 'asc' },
      }),
      this.prisma.client.codPayoutBatch.findMany({
        where: { organizationId, businessId },
        orderBy: { payoutDate: 'desc' },
        take: 30,
      }),
    ]);

    const overdueCutoff = new Date(
      Date.now() - overdueDays * 24 * 60 * 60 * 1000,
    );
    let totalPendingCodPoisha = 0n;
    let totalExpectedNetPoisha = 0n;
    let overdueCount = 0;

    const pendingShipments = unsettled.map((s) => {
      const isOverdue = Boolean(s.deliveredAt && s.deliveredAt < overdueCutoff);
      if (isOverdue) overdueCount++;
      const expectedNet =
        s.postedCourierFeePoisha > 0n
          ? s.codAmountPoisha > s.postedCourierFeePoisha
            ? s.codAmountPoisha - s.postedCourierFeePoisha
            : 0n
          : s.netReceivablePoisha;
      totalPendingCodPoisha += s.codAmountPoisha;
      totalExpectedNetPoisha += expectedNet;
      return { ...s, isOverdue };
    });

    return {
      overdueThresholdDays: overdueDays,
      overdueCount,
      pendingCount: pendingShipments.length,
      totalPendingCodPoisha,
      totalExpectedNetPoisha,
      pendingShipments,
      recentBatches: batches,
    };
  }

  async settleCodPayout(
    user: AuthenticatedUser,
    businessId: string,
    dto: SettleCodPayoutDto,
  ) {
    const shipments = await this.prisma.client.shipment.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        isCodSettled: false,
        OR: [
          { id: { in: dto.shipmentIdentifiers } },
          { consignmentId: { in: dto.shipmentIdentifiers } },
          { trackingCode: { in: dto.shipmentIdentifiers } },
        ],
      },
    });

    if (shipments.length === 0) {
      throw new NotFoundException(
        'No matching unsettled shipments found for the provided IDs/consignments.',
      );
    }

    const totalCodCollectedPoisha = shipments.reduce(
      (s, sh) => s + sh.codAmountPoisha,
      0n,
    );
    const alreadyPostedFeesPoisha = shipments.reduce(
      (s, sh) => s + sh.postedCourierFeePoisha,
      0n,
    );
    const netReceivedPoisha = bdtToPoisha(dto.netReceivedBdt);
    const math = computeCodSettlementMath({
      totalCodCollectedPoisha,
      alreadyPostedFeesPoisha,
      netReceivedPoisha,
    });
    const actualTotalFeesPoisha =
      totalCodCollectedPoisha > netReceivedPoisha
        ? totalCodCollectedPoisha - netReceivedPoisha
        : 0n;

    const settledAccount = dto.settledAccountCode || '1010';
    const lines: BalancedJournalLineInput[] = [];
    if (netReceivedPoisha > 0n) {
      lines.push({
        accountCode: settledAccount,
        debitPoisha: netReceivedPoisha,
        creditPoisha: 0n,
        description: `Courier COD Payout (${dto.provider}: ${dto.referenceCode})`,
      });
    }
    if (math.feeVariancePoisha > 0n) {
      lines.push({
        accountCode: '5100',
        debitPoisha: math.feeVariancePoisha,
        creditPoisha: 0n,
        description: `Courier Fee Variance (additional charge: ${dto.referenceCode})`,
      });
    } else if (math.feeVariancePoisha < 0n) {
      lines.push({
        accountCode: '5100',
        debitPoisha: 0n,
        creditPoisha: -math.feeVariancePoisha,
        description: `Courier Fee Variance (fee rebate/over-estimate reversal: ${dto.referenceCode})`,
      });
    }
    if (math.expectedReceivablePoisha > 0n) {
      lines.push({
        accountCode: '1100',
        debitPoisha: 0n,
        creditPoisha: math.expectedReceivablePoisha,
        description: `Clear Courier COD Receivable (${shipments.length} parcels)`,
      });
    }

    const batch = await this.prisma.client.$transaction(async (tx) => {
      const journal =
        lines.length >= 2
          ? await this.ledger.postBalancedEntryInTx(tx, {
              organizationId: user.organizationId,
              businessId,
              actorUserId: user.id,
              sourceType: JournalSourceType.COURIER_SETTLEMENT,
              description: `COD Payout Reconciliation ${dto.provider} (${dto.referenceCode})`,
              lines,
            })
          : null;

      const created = await tx.codPayoutBatch.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          provider: dto.provider as CourierProvider,
          referenceCode: dto.referenceCode.trim(),
          settledAccountCode: settledAccount,
          totalCodCollectedPoisha,
          totalFeesDeductedPoisha: actualTotalFeesPoisha,
          netReceivedPoisha,
          consignmentCount: shipments.length,
          note: dto.note?.trim() || null,
          journalEntryId: journal?.id ?? null,
        },
      });

      await tx.shipment.updateMany({
        where: { id: { in: shipments.map((s) => s.id) } },
        data: {
          isCodSettled: true,
          codSettledAt: new Date(),
          codPayoutBatchId: created.id,
        },
      });

      return created;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'COD_PAYOUT_SETTLED',
      entityType: 'CodPayoutBatch',
      entityId: batch.id,
      after: {
        provider: dto.provider,
        referenceCode: dto.referenceCode,
        consignmentCount: shipments.length,
        netReceivedPoisha,
      },
    });

    return batch;
  }

  /**
   * Bulk Courier Dispatch across multiple confirmed/packing orders.
   */
  async bulkDispatchOrders(
    user: AuthenticatedUser,
    businessId: string,
    dto: BulkDispatchOrdersDto,
  ) {
    const succeeded: Array<{ orderId: string; trackingCode: string | null; provider: string }> = [];
    const failed: Array<{ orderId: string; error: string }> = [];

    for (const orderId of dto.orderIds) {
      try {
        const sh = await this.dispatchOrder(user, businessId, orderId, {
          provider: dto.provider,
          estimatedDeliveryFeeBdt: dto.estimatedDeliveryFeeBdt,
          codFeeBps: dto.codFeeBps,
          note: dto.note,
        });
        succeeded.push({
          orderId,
          trackingCode: sh.trackingCode,
          provider: sh.provider,
        });
      } catch (err) {
        failed.push({
          orderId,
          error: err instanceof Error ? err.message : 'Dispatch failed',
        });
      }
    }

    return {
      total: dto.orderIds.length,
      succeededCount: succeeded.length,
      failedCount: failed.length,
      succeeded,
      failed,
    };
  }

  /**
   * Parses Steadfast/Pathao/RedX COD Payout CSV statements, matches consignments & flags discrepancies.
   * When dryRun=false, settles all matched unsettled shipments into Double-Entry Ledger.
   */
  async importCodPayoutCsv(
    user: AuthenticatedUser,
    businessId: string,
    dto: ImportCodCsvDto,
  ) {
    const parsed = parseCodPayoutCsv(dto.csvText);
    if (parsed.rows.length === 0) {
      throw new BadRequestException(
        parsed.skippedRows[0]?.reason || 'No valid COD rows found in CSV.',
      );
    }

    const identifiers = [...new Set(parsed.rows.map((r) => r.identifier))];
    const shipments = await this.prisma.client.shipment.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        OR: [
          { consignmentId: { in: identifiers } },
          { trackingCode: { in: identifiers } },
          { order: { orderNumber: { in: identifiers } } },
        ],
      },
      include: {
        order: { select: { orderNumber: true, customerName: true } },
      },
    });

    const lookup = new Map<string, (typeof shipments)[number]>();
    for (const sh of shipments) {
      if (sh.consignmentId) lookup.set(sh.consignmentId, sh);
      if (sh.trackingCode) lookup.set(sh.trackingCode, sh);
      lookup.set(sh.order.orderNumber, sh);
    }

    const matched: Array<{
      shipmentId: string;
      orderNumber: string;
      identifier: string;
      csvCodPoisha: bigint;
      csvFeePoisha: bigint;
      csvNetPoisha: bigint;
      expectedNetPoisha: bigint;
      variancePoisha: bigint;
    }> = [];
    const alreadySettled: Array<{ identifier: string; orderNumber: string }> = [];
    const unmatched: Array<{ rowNumber: number; identifier: string; csvNetPoisha: bigint }> = [];
    const matchedShipmentIds = new Set<string>();

    for (const row of parsed.rows) {
      const sh = lookup.get(row.identifier);
      if (!sh) {
        unmatched.push({
          rowNumber: row.rowNumber,
          identifier: row.identifier,
          csvNetPoisha: row.netPayablePoisha,
        });
        continue;
      }
      if (sh.isCodSettled) {
        alreadySettled.push({
          identifier: row.identifier,
          orderNumber: sh.order.orderNumber,
        });
        continue;
      }
      if (matchedShipmentIds.has(sh.id)) continue;
      matchedShipmentIds.add(sh.id);

      matched.push({
        shipmentId: sh.id,
        orderNumber: sh.order.orderNumber,
        identifier: row.identifier,
        csvCodPoisha: row.codAmountPoisha,
        csvFeePoisha: row.feePoisha,
        csvNetPoisha: row.netPayablePoisha,
        expectedNetPoisha: sh.netReceivablePoisha,
        variancePoisha: row.netPayablePoisha - sh.netReceivablePoisha,
      });
    }

    const totalCsvNetPoisha = matched.reduce((s, m) => s + m.csvNetPoisha, 0n);
    const totalExpectedNetPoisha = matched.reduce((s, m) => s + m.expectedNetPoisha, 0n);
    const discrepancies = matched.filter((m) => m.variancePoisha !== 0n);

    const preview = {
      totalRowsParsed: parsed.rows.length,
      skippedRows: parsed.skippedRows,
      matchedCount: matched.length,
      alreadySettledCount: alreadySettled.length,
      unmatchedCount: unmatched.length,
      discrepancyCount: discrepancies.length,
      totalCsvNetPoisha,
      totalExpectedNetPoisha,
      matched,
      alreadySettled,
      unmatched,
      discrepancies,
    };

    if (dto.dryRun !== false) {
      return { dryRun: true, preview, settlement: null };
    }

    if (matched.length === 0) {
      throw new BadRequestException(
        'No unsettled matching shipments found in CSV to settle.',
      );
    }

    const settlement = await this.settleCodPayout(user, businessId, {
      provider: dto.provider,
      referenceCode: dto.referenceCode,
      shipmentIdentifiers: matched.map((m) => m.shipmentId),
      netReceivedBdt: poishaToBdt(totalCsvNetPoisha),
      settledAccountCode: dto.settledAccountCode || '1010',
      note: `Imported via CSV (${matched.length} matched, ${unmatched.length} unmatched)`,
    });

    return { dryRun: false, preview, settlement };
  }

  /**
   * High-velocity 1-Click Confirm & Book Courier action (with graceful confirmation fallback if courier fails).
   */
  async confirmAndDispatchOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: ConfirmAndDispatchOrderDto,
  ) {
    const [order, business] = await Promise.all([
      this.prisma.client.order.findFirst({
        where: { id: orderId, organizationId: user.organizationId, businessId },
        include: { shipment: true },
      }),
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { operationalSettings: true },
      }),
    ]);

    if (!order) throw new NotFoundException('Order not found.');
    const settings = parseOperationalSettings(business?.operationalSettings);

    let updatedOrder = order;
    if (
      order.status === OrderStatus.PENDING ||
      order.status === OrderStatus.FOLLOW_UP
    ) {
      updatedOrder = (await this.ordersService.updateStatus(
        user,
        user.organizationId,
        businessId,
        orderId,
        {
          status: OrderStatus.CONFIRMED as unknown as never,
          note: dto.note || 'Order confirmed',
        },
      )) as unknown as typeof order;
    }

    if (dto.skipCourierBooking) {
      return {
        order: updatedOrder,
        shipment: null,
        courierBooked: false,
        warning: null,
      };
    }

    const chosenProvider =
      (dto.provider as CourierProvider | undefined) ||
      (settings.defaultCourier as CourierProvider);

    try {
      const shipment = await this.dispatchOrder(user, businessId, orderId, {
        provider: chosenProvider as unknown as ConfirmAndDispatchOrderDto['provider'] & never,
        estimatedDeliveryFeeBdt: dto.estimatedDeliveryFeeBdt,
        codFeeBps: dto.codFeeBps,
        note: dto.note,
      });
      const reloaded = await this.prisma.client.order.findUnique({
        where: { id: orderId },
        include: { items: true, shipment: true },
      });
      return {
        order: reloaded ?? updatedOrder,
        shipment,
        courierBooked: true,
        warning: null,
      };
    } catch (err) {
      const warning =
        err instanceof Error ? err.message : 'Courier booking failed after confirmation';
      const reloaded = await this.prisma.client.order.findUnique({
        where: { id: orderId },
        include: { items: true, shipment: true },
      });
      return {
        order: reloaded ?? updatedOrder,
        shipment: null,
        courierBooked: false,
        warning,
      };
    }
  }

  /**
   * Sync all active non-terminal courier shipments for a business (max 100 per pass, chunks of 5).
   */
  async syncAllActiveShipments(user: AuthenticatedUser, businessId: string) {
    const activeShipments = await this.prisma.client.shipment.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        consignmentId: { not: null },
        provider: { in: [CourierProvider.STEADFAST, CourierProvider.PATHAO, CourierProvider.REDX] },
        status: {
          in: [
            ShipmentStatus.BOOKED,
            ShipmentStatus.IN_TRANSIT,
            ShipmentStatus.RETURN_IN_TRANSIT,
          ],
        },
      },
      orderBy: { lastSyncedAt: 'asc' },
      take: 100,
    });

    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const errors: Array<{ shipmentId: string; consignmentId: string | null; error: string }> = [];

    for (let i = 0; i < activeShipments.length; i += 5) {
      const chunk = activeShipments.slice(i, i + 5);
      const settled = await Promise.allSettled(
        chunk.map((sh) => this.syncShipmentStatus(user, businessId, sh.id)),
      );
      settled.forEach((res, idx) => {
        const sh = chunk[idx]!;
        if (res.status === 'fulfilled') {
          if (res.value.skipped) skippedCount += 1;
          else updatedCount += 1;
        } else {
          failedCount += 1;
          errors.push({
            shipmentId: sh.id,
            consignmentId: sh.consignmentId,
            error:
              res.reason instanceof Error
                ? res.reason.message
                : 'Courier status check failed',
          });
        }
      });
    }

    return {
      totalChecked: activeShipments.length,
      updatedCount,
      skippedCount,
      failedCount,
      errors: errors.slice(0, 10),
    };
  }

  /**
   * Unified Multi-Business Sync All Active Couriers across accessible businesses.
   */
  async syncAllAccessibleBusinessShipments(
    user: AuthenticatedUser,
    targetBusinessId?: string,
  ) {
    let businessIds: string[];
    if (user.isSuperAdmin) {
      const list = await this.prisma.client.business.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          ...(targetBusinessId && targetBusinessId !== 'ALL'
            ? { id: targetBusinessId }
            : {}),
        },
        select: { id: true },
      });
      businessIds = list.map((b) => b.id);
    } else {
      const allowed = user.memberships
        .filter((m) => hasPermission(m.role as UserRole, 'orders:dispatch'))
        .map((m) => m.businessId);
      businessIds =
        targetBusinessId && targetBusinessId !== 'ALL'
          ? allowed.filter((id) => id === targetBusinessId)
          : allowed;
    }

    let totalChecked = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const bizId of businessIds) {
      const res = await this.syncAllActiveShipments(user, bizId);
      totalChecked += res.totalChecked;
      updatedCount += res.updatedCount;
      skippedCount += res.skippedCount;
      failedCount += res.failedCount;
    }

    return {
      businessesSynced: businessIds.length,
      totalChecked,
      updatedCount,
      skippedCount,
      failedCount,
    };
  }

  /**
   * Batch Fraud Check across up to 25 unique BD phone numbers from the current Orders view.
   */
  async batchCheckCustomerFraud(
    user: AuthenticatedUser,
    businessId: string,
    phones: string[],
    force = false,
  ) {
    const uniqueNormalized = [
      ...new Set(
        phones
          .map((p) => normalizeBdPhone(p))
          .filter((p): p is string => Boolean(p)),
      ),
    ].slice(0, 25);

    const results: Record<
      string,
      Awaited<ReturnType<CouriersService['checkCustomerFraud']>>
    > = {};
    let checkedCount = 0;

    for (let i = 0; i < uniqueNormalized.length; i += 4) {
      const chunk = uniqueNormalized.slice(i, i + 4);
      const settled = await Promise.allSettled(
        chunk.map((phone) =>
          this.checkCustomerFraud(user, businessId, phone, force),
        ),
      );
      settled.forEach((res, idx) => {
        const phone = chunk[idx]!;
        if (res.status === 'fulfilled') {
          results[phone] = res.value;
          checkedCount += 1;
        }
      });
    }

    return { checkedCount, results };
  }
}
