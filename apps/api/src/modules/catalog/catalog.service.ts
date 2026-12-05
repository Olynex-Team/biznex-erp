import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ItemType,
  Prisma,
  ProductSourcingMode,
  StockMovementType,
} from '@biznex/database';
import {
  bdtToPoisha,
  fromStoredQty,
  getDefaultQuantityScale,
  resolveItemClassification,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { parseCatalogCsv } from './catalog-csv.util';
import {
  BulkImportCatalogDto,
  BulkUpdateVariantsDto,
  CreateProductDto,
  CreateVariantInputDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './catalog.dto';

function slugify(value: string): string {
  const base = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `item-${Date.now()}`;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
  ) {}

  async listProducts(
    organizationId: string,
    businessId: string,
    search?: string,
  ) {
    const products = await this.prisma.client.product.findMany({
      where: {
        organizationId,
        businessId,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { category: { contains: search, mode: 'insensitive' } },
                {
                  variants: {
                    some: {
                      OR: [
                        { sku: { contains: search, mode: 'insensitive' } },
                        { barcode: { contains: search, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        variants: {
          orderBy: { createdAt: 'asc' },
          include: {
            stockLevels: {
              select: {
                warehouseId: true,
                quantityOnHand: true,
                quantityAllocated: true,
                quantityDamaged: true,
              },
            },
            bundleComponents: {
              include: {
                componentVariant: {
                  select: { id: true, sku: true, variantName: true, product: { select: { name: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return products.map((p) => ({
      ...p,
      variants: p.variants.map((v) => {
        const onHand = v.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
        const allocated = v.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
        const damaged = v.stockLevels.reduce((s, l) => s + l.quantityDamaged, 0);
        return {
          ...v,
          stockSummary: {
            quantityOnHand: onHand,
            quantityAllocated: allocated,
            quantityAvailable: Math.max(0, onHand - allocated),
            quantityDamaged: damaged,
            isLowStock: !p.isBundle && p.sourcingMode !== 'SERVICE' && onHand - allocated <= p.lowStockAlertAt,
          },
        };
      }),
    }));
  }

  async searchVariants(
    organizationId: string,
    businessId: string,
    query?: string,
    channel?: string,
  ) {
    const channelUpper = (channel || '').trim().toUpperCase();
    const productFilter: Prisma.ProductWhereInput = {
      isActive: true,
      ...(channelUpper === 'POS' ? { isSellableInPos: true } : {}),
      ...(channelUpper === 'ONLINE' ? { isSellableOnline: true } : {}),
      ...(channelUpper === 'BOM' ? { isConsumableInBom: true } : {}),
      ...(channelUpper === 'PURCHASE' ? { isPurchasable: true } : {}),
    };

    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId,
        businessId,
        isActive: true,
        product: productFilter,
        ...(query
          ? {
              OR: [
                { sku: { contains: query, mode: 'insensitive' } },
                { barcode: { contains: query, mode: 'insensitive' } },
                { variantName: { contains: query, mode: 'insensitive' } },
                { product: { name: { contains: query, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            category: true,
            sourcingMode: true,
            itemType: true,
            inventoryAccountCode: true,
            isSellableInPos: true,
            isSellableOnline: true,
            isBundle: true,
            trackExpiry: true,
            deliveryRates: true,
          },
        },
        stockLevels: {
          select: { quantityOnHand: true, quantityAllocated: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return variants.map((v) => {
      const onHand = v.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
      const allocated = v.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
      const available = Math.max(0, onHand - allocated);
      return {
        ...v,
        quantityOnHand: onHand,
        quantityAllocated: allocated,
        quantityAvailable: available,
        displayQuantityOnHand: fromStoredQty(onHand, v.quantityScale),
        displayQuantityAvailable: fromStoredQty(available, v.quantityScale),
      };
    });
  }

  async createProduct(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateProductDto,
  ) {
    const skus = dto.variants.map((v) => v.sku.trim().toUpperCase());
    const existingSkus = await this.prisma.client.productVariant.findMany({
      where: { businessId, sku: { in: skus } },
      select: { sku: true },
    });
    if (existingSkus.length > 0) {
      throw new ConflictException(
        `SKU(s) already exist in this business: ${existingSkus.map((e) => e.sku).join(', ')}`,
      );
    }

    let slug = slugify(dto.name);
    const slugTaken = await this.prisma.client.product.findUnique({
      where: { businessId_slug: { businessId, slug } },
    });
    if (slugTaken) {
      slug = `${slug}-${Date.now().toString().slice(-4)}`;
    }

    const classification = resolveItemClassification({
      itemType: dto.itemType,
      sourcingMode: dto.sourcingMode,
      category: dto.category,
      inventoryAccountCode: dto.inventoryAccountCode,
      trackInventory: dto.trackInventory,
      isSellableInPos: dto.isSellableInPos,
      isSellableOnline: dto.isSellableOnline,
      isPurchasable: dto.isPurchasable,
      isConsumableInBom: dto.isConsumableInBom,
      allowNegativeStock: dto.allowNegativeStock,
    });

    const created = await this.prisma.client.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          name: dto.name.trim(),
          slug,
          category: dto.category?.trim() || null,
          collections: (dto.collections || []).map((c) => c.trim()).filter(Boolean),
          tags: (dto.tags || []).map((t) => t.trim()).filter(Boolean),
          description: dto.description?.trim() || null,
          sourcingMode:
            (dto.sourcingMode as ProductSourcingMode) ||
            ProductSourcingMode.PURCHASED,
          itemType: classification.itemType as ItemType,
          inventoryAccountCode: classification.inventoryAccountCode,
          trackInventory: classification.trackInventory,
          isSellableInPos: classification.isSellableInPos,
          isSellableOnline: classification.isSellableOnline,
          isPurchasable: classification.isPurchasable,
          isConsumableInBom: classification.isConsumableInBom,
          allowNegativeStock: classification.allowNegativeStock,
          isBundle: Boolean(dto.isBundle),
          trackExpiry: Boolean(dto.trackExpiry),
          lowStockAlertAt: dto.lowStockAlertAt ?? 10,
          imageUrl: dto.imageUrl?.trim() || null,
          galleryUrls: (dto.galleryUrls || []).map((u) => u.trim()).filter(Boolean),
          deliveryRates: dto.deliveryRates
            ? (dto.deliveryRates as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          packageTiers: dto.packageTiers
            ? (dto.packageTiers as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          optionDefinitions: dto.optionDefinitions
            ? (dto.optionDefinitions as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });

      for (const v of dto.variants) {
        const retailPoisha = bdtToPoisha(v.retailPriceBdt);
        const stockUnit = v.stockUnit?.trim().toLowerCase() || 'pcs';
        const quantityScale =
          v.quantityScale ?? getDefaultQuantityScale(stockUnit);
        const variant = await tx.productVariant.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            productId: product.id,
            sku: v.sku.trim().toUpperCase(),
            barcode: v.barcode?.trim() || null,
            variantName: v.variantName?.trim() || 'Default',
            attributes: v.attributes
              ? (v.attributes as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            retailPricePoisha: retailPoisha,
            compareAtPricePoisha:
              v.compareAtPriceBdt !== undefined
                ? bdtToPoisha(v.compareAtPriceBdt)
                : null,
            posPricePoisha:
              v.posPriceBdt !== undefined
                ? bdtToPoisha(v.posPriceBdt)
                : retailPoisha,
            wholesalePricePoisha:
              v.wholesalePriceBdt !== undefined
                ? bdtToPoisha(v.wholesalePriceBdt)
                : retailPoisha,
            defaultCostPoisha: bdtToPoisha(v.defaultCostBdt ?? 0),
            weightGrams: v.weightGrams ?? null,
            stockUnit,
            purchaseUnit: v.purchaseUnit?.trim().toLowerCase() || null,
            purchaseUnitMultiplier: v.purchaseUnitMultiplier ?? 1,
            quantityScale,
          },
        });

        if (dto.isBundle && v.bundleComponents && v.bundleComponents.length > 0) {
          await tx.bundleComponent.createMany({
            data: v.bundleComponents.map((c) => ({
              bundleVariantId: variant.id,
              componentVariantId: c.componentVariantId,
              quantity: c.quantity,
            })),
          });
        }
      }

      return tx.product.findUniqueOrThrow({
        where: { id: product.id },
        include: {
          variants: { include: { bundleComponents: true } },
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PRODUCT_CREATED',
      entityType: 'Product',
      entityId: created.id,
      after: {
        name: created.name,
        sourcingMode: created.sourcingMode,
        variantSkus: created.variants.map((v) => v.sku),
      },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'catalog.updated', {
      action: 'PRODUCT_CREATED',
      productId: created.id,
      name: created.name,
      variantSkus: created.variants.map((v) => v.sku),
    });

    return created;
  }

  async addVariant(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    dto: CreateVariantInputDto,
  ) {
    const product = await this.prisma.client.product.findFirst({
      where: { id: productId, organizationId: user.organizationId, businessId },
    });
    if (!product) {
      throw new NotFoundException('Product not found in this business.');
    }

    const sku = dto.sku.trim().toUpperCase();
    const existing = await this.prisma.client.productVariant.findUnique({
      where: { businessId_sku: { businessId, sku } },
    });
    if (existing) {
      throw new ConflictException(`SKU "${sku}" already exists.`);
    }

    const retailPoisha = bdtToPoisha(dto.retailPriceBdt);
    const stockUnit = dto.stockUnit?.trim().toLowerCase() || 'pcs';
    const quantityScale = dto.quantityScale ?? getDefaultQuantityScale(stockUnit);
    return this.prisma.client.productVariant.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        productId,
        sku,
        barcode: dto.barcode?.trim() || null,
        variantName: dto.variantName?.trim() || 'Variant',
        attributes: dto.attributes
          ? (dto.attributes as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        retailPricePoisha: retailPoisha,
        compareAtPricePoisha:
          dto.compareAtPriceBdt !== undefined
            ? bdtToPoisha(dto.compareAtPriceBdt)
            : null,
        posPricePoisha:
          dto.posPriceBdt !== undefined
            ? bdtToPoisha(dto.posPriceBdt)
            : retailPoisha,
        wholesalePricePoisha:
          dto.wholesalePriceBdt !== undefined
            ? bdtToPoisha(dto.wholesalePriceBdt)
            : retailPoisha,
        defaultCostPoisha: bdtToPoisha(dto.defaultCostBdt ?? 0),
        weightGrams: dto.weightGrams ?? null,
        stockUnit,
        purchaseUnit: dto.purchaseUnit?.trim().toLowerCase() || null,
        purchaseUnitMultiplier: dto.purchaseUnitMultiplier ?? 1,
        quantityScale,
      },
    });
  }

  async updateVariant(
    user: AuthenticatedUser,
    businessId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    const existing = await this.prisma.client.productVariant.findFirst({
      where: { id: variantId, organizationId: user.organizationId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Variant not found.');
    }

    const nextUnit =
      dto.stockUnit !== undefined
        ? dto.stockUnit.trim().toLowerCase() || 'pcs'
        : undefined;
    const nextScale =
      dto.quantityScale !== undefined
        ? dto.quantityScale
        : nextUnit !== undefined
          ? getDefaultQuantityScale(nextUnit)
          : undefined;

    const updated = await this.prisma.client.productVariant.update({
      where: { id: variantId },
      data: {
        ...(dto.variantName !== undefined ? { variantName: dto.variantName.trim() } : {}),
        ...(dto.barcode !== undefined ? { barcode: dto.barcode.trim() || null } : {}),
        ...(dto.attributes !== undefined
          ? { attributes: dto.attributes as Prisma.InputJsonValue }
          : {}),
        ...(dto.retailPriceBdt !== undefined
          ? { retailPricePoisha: bdtToPoisha(dto.retailPriceBdt) }
          : {}),
        ...(dto.compareAtPriceBdt !== undefined
          ? { compareAtPricePoisha: bdtToPoisha(dto.compareAtPriceBdt) }
          : {}),
        ...(dto.posPriceBdt !== undefined
          ? { posPricePoisha: bdtToPoisha(dto.posPriceBdt) }
          : {}),
        ...(dto.wholesalePriceBdt !== undefined
          ? { wholesalePricePoisha: bdtToPoisha(dto.wholesalePriceBdt) }
          : {}),
        ...(dto.defaultCostBdt !== undefined
          ? { defaultCostPoisha: bdtToPoisha(dto.defaultCostBdt) }
          : {}),
        ...(dto.weightGrams !== undefined ? { weightGrams: dto.weightGrams } : {}),
        ...(nextUnit !== undefined ? { stockUnit: nextUnit } : {}),
        ...(dto.purchaseUnit !== undefined
          ? { purchaseUnit: dto.purchaseUnit.trim().toLowerCase() || null }
          : {}),
        ...(dto.purchaseUnitMultiplier !== undefined
          ? { purchaseUnitMultiplier: dto.purchaseUnitMultiplier }
          : {}),
        ...(nextScale !== undefined ? { quantityScale: nextScale } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'catalog.updated', {
      action: 'VARIANT_UPDATED',
      productId: updated.productId,
      variantId: updated.id,
      sku: updated.sku,
    });

    return updated;
  }

  async updateProduct(
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    dto: UpdateProductDto,
  ) {
    const existing = await this.prisma.client.product.findFirst({
      where: { id: productId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Product not found.');

    const updated = await this.prisma.client.product.update({
      where: { id: productId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.category !== undefined ? { category: dto.category.trim() || null } : {}),
        ...(dto.collections !== undefined
          ? { collections: dto.collections.map((c) => c.trim()).filter(Boolean) }
          : {}),
        ...(dto.tags !== undefined
          ? { tags: dto.tags.map((t) => t.trim()).filter(Boolean) }
          : {}),
        ...(dto.description !== undefined
          ? { description: dto.description.trim() || null }
          : {}),
        ...(dto.sourcingMode !== undefined
          ? { sourcingMode: dto.sourcingMode as ProductSourcingMode }
          : {}),
        ...(dto.itemType !== undefined ? { itemType: dto.itemType as ItemType } : {}),
        ...(dto.inventoryAccountCode !== undefined
          ? { inventoryAccountCode: dto.inventoryAccountCode.trim() || '1220' }
          : {}),
        ...(dto.trackInventory !== undefined ? { trackInventory: dto.trackInventory } : {}),
        ...(dto.isSellableInPos !== undefined ? { isSellableInPos: dto.isSellableInPos } : {}),
        ...(dto.isSellableOnline !== undefined ? { isSellableOnline: dto.isSellableOnline } : {}),
        ...(dto.isPurchasable !== undefined ? { isPurchasable: dto.isPurchasable } : {}),
        ...(dto.isConsumableInBom !== undefined ? { isConsumableInBom: dto.isConsumableInBom } : {}),
        ...(dto.allowNegativeStock !== undefined ? { allowNegativeStock: dto.allowNegativeStock } : {}),
        ...(dto.trackExpiry !== undefined ? { trackExpiry: dto.trackExpiry } : {}),
        ...(dto.lowStockAlertAt !== undefined
          ? { lowStockAlertAt: dto.lowStockAlertAt }
          : {}),
        ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl.trim() || null } : {}),
        ...(dto.galleryUrls !== undefined
          ? { galleryUrls: dto.galleryUrls.map((u) => u.trim()).filter(Boolean) }
          : {}),
        ...(dto.deliveryRates !== undefined
          ? { deliveryRates: dto.deliveryRates as Prisma.InputJsonValue }
          : {}),
        ...(dto.packageTiers !== undefined
          ? { packageTiers: dto.packageTiers as Prisma.InputJsonValue }
          : {}),
        ...(dto.optionDefinitions !== undefined
          ? { optionDefinitions: dto.optionDefinitions as Prisma.InputJsonValue }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { variants: true },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PRODUCT_UPDATED',
      entityType: 'Product',
      entityId: productId,
      after: { name: updated.name, category: updated.category, isActive: updated.isActive },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'catalog.updated', {
      action: 'PRODUCT_UPDATED',
      productId: updated.id,
      name: updated.name,
      variantSkus: updated.variants.map((v) => v.sku),
    });

    return updated;
  }

  /**
   * Bulk price / weight / cost update across multiple SKUs in one atomic transaction.
   */
  async bulkUpdateVariants(
    user: AuthenticatedUser,
    businessId: string,
    dto: BulkUpdateVariantsDto,
  ) {
    const updatedCount = await this.prisma.client.$transaction(async (tx) => {
      let count = 0;
      for (const item of dto.updates) {
        const res = await tx.productVariant.updateMany({
          where: {
            id: item.variantId,
            organizationId: user.organizationId,
            businessId,
          },
          data: {
            ...(item.variantName !== undefined ? { variantName: item.variantName.trim() } : {}),
            ...(item.barcode !== undefined ? { barcode: item.barcode.trim() || null } : {}),
            ...(item.retailPriceBdt !== undefined
              ? { retailPricePoisha: bdtToPoisha(item.retailPriceBdt) }
              : {}),
            ...(item.compareAtPriceBdt !== undefined
              ? { compareAtPricePoisha: bdtToPoisha(item.compareAtPriceBdt) }
              : {}),
            ...(item.posPriceBdt !== undefined
              ? { posPricePoisha: bdtToPoisha(item.posPriceBdt) }
              : {}),
            ...(item.wholesalePriceBdt !== undefined
              ? { wholesalePricePoisha: bdtToPoisha(item.wholesalePriceBdt) }
              : {}),
            ...(item.defaultCostBdt !== undefined
              ? { defaultCostPoisha: bdtToPoisha(item.defaultCostBdt) }
              : {}),
            ...(item.weightGrams !== undefined ? { weightGrams: item.weightGrams } : {}),
            ...(item.isActive !== undefined ? { isActive: item.isActive } : {}),
          },
        });
        count += res.count;
      }
      return count;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'VARIANTS_BULK_UPDATED',
      entityType: 'ProductVariant',
      after: { updatedCount },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'catalog.updated', {
      action: 'VARIANTS_BULK_UPDATED',
      updatedCount,
    });

    return { updatedCount };
  }

  /**
   * Bulk CSV catalog importer: creates Products + Variants and optional Opening Stock batches in default warehouse.
   */
  async bulkImportCatalog(
    user: AuthenticatedUser,
    businessId: string,
    dto: BulkImportCatalogDto,
  ) {
    if (!dto.csvText || !dto.csvText.trim()) {
      throw new BadRequestException('csvText is required for catalog import.');
    }

    const { rows, skipped } = parseCatalogCsv(dto.csvText);
    if (rows.length === 0) {
      throw new BadRequestException(
        skipped[0]?.reason || 'No valid product rows found in CSV.',
      );
    }

    const existingVariants = await this.prisma.client.productVariant.findMany({
      where: {
        businessId,
        sku: { in: rows.map((r) => r.sku) },
      },
      select: { sku: true },
    });
    const existingSkuSet = new Set(existingVariants.map((v) => v.sku));
    const skippedSkus: string[] = [];

    const byProductName = new Map<string, typeof rows>();
    for (const row of rows) {
      if (existingSkuSet.has(row.sku)) {
        skippedSkus.push(row.sku);
        continue;
      }
      existingSkuSet.add(row.sku);
      const list = byProductName.get(row.productName) || [];
      list.push(row);
      byProductName.set(row.productName, list);
    }

    const result = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({
        where: { organizationId: user.organizationId, businessId, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      if (!warehouse) {
        throw new BadRequestException('Default warehouse not found for this business.');
      }

      let createdProducts = 0;
      let createdVariants = 0;
      let openingStockUnits = 0;

      for (const [productName, groupRows] of byProductName.entries()) {
        const first = groupRows[0]!;
        let product = await tx.product.findFirst({
          where: {
            organizationId: user.organizationId,
            businessId,
            name: { equals: productName, mode: 'insensitive' },
          },
        });

        if (!product) {
          let slug = slugify(productName);
          const slugTaken = await tx.product.findUnique({
            where: { businessId_slug: { businessId, slug } },
          });
          if (slugTaken) {
            slug = `${slug}-${Date.now().toString().slice(-4)}`;
          }
          const importedSourcingMode =
            (first.sourcingMode as ProductSourcingMode) ||
            ProductSourcingMode.PURCHASED;
          const importedClassification = resolveItemClassification({
            sourcingMode: importedSourcingMode,
            category: first.category ?? null,
          });
          product = await tx.product.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              name: productName,
              slug,
              category: first.category ?? null,
              sourcingMode: importedSourcingMode,
              itemType: importedClassification.itemType as ItemType,
              inventoryAccountCode: importedClassification.inventoryAccountCode,
              trackInventory: importedClassification.trackInventory,
              isSellableInPos: importedClassification.isSellableInPos,
              isSellableOnline: importedClassification.isSellableOnline,
              isPurchasable: importedClassification.isPurchasable,
              isConsumableInBom: importedClassification.isConsumableInBom,
              allowNegativeStock: importedClassification.allowNegativeStock,
              imageUrl: first.imageUrl ?? null,
            },
          });
          createdProducts += 1;
        }

        for (const r of groupRows) {
          const retailPoisha = bdtToPoisha(r.retailPriceBdt);
          const variant = await tx.productVariant.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              productId: product.id,
              sku: r.sku,
              barcode: r.barcode ?? null,
              variantName: r.variantName,
              attributes: r.attributes
                ? (r.attributes as Prisma.InputJsonValue)
                : Prisma.JsonNull,
              retailPricePoisha: retailPoisha,
              compareAtPricePoisha:
                r.compareAtPriceBdt !== undefined
                  ? bdtToPoisha(r.compareAtPriceBdt)
                  : null,
              posPricePoisha:
                r.posPriceBdt !== undefined ? bdtToPoisha(r.posPriceBdt) : retailPoisha,
              wholesalePricePoisha:
                r.wholesalePriceBdt !== undefined
                  ? bdtToPoisha(r.wholesalePriceBdt)
                  : retailPoisha,
              defaultCostPoisha: bdtToPoisha(r.defaultCostBdt ?? 0),
              weightGrams: r.weightGrams ?? null,
            },
          });
          createdVariants += 1;

          if (r.openingStockQty && r.openingStockQty > 0) {
            const unitCostPoisha = bdtToPoisha(r.defaultCostBdt ?? 0);
            const batchCode = `IMP-${r.sku}-${Date.now().toString().slice(-5)}`;
            const batch = await tx.stockBatch.create({
              data: {
                organizationId: user.organizationId,
                businessId,
                warehouseId: warehouse.id,
                variantId: variant.id,
                batchCode,
                sourceType: 'OPENING',
                unitCostPoisha,
                initialQuantity: r.openingStockQty,
                remainingQuantity: r.openingStockQty,
              },
            });

            const level = await tx.stockLevel.upsert({
              where: {
                warehouseId_variantId: {
                  warehouseId: warehouse.id,
                  variantId: variant.id,
                },
              },
              update: {
                quantityOnHand: { increment: r.openingStockQty },
              },
              create: {
                organizationId: user.organizationId,
                businessId,
                warehouseId: warehouse.id,
                variantId: variant.id,
                quantityOnHand: r.openingStockQty,
              },
            });

            await tx.stockMovement.create({
              data: {
                organizationId: user.organizationId,
                businessId,
                warehouseId: warehouse.id,
                variantId: variant.id,
                batchId: batch.id,
                movementType: StockMovementType.IN_RECEIPT,
                quantityDelta: r.openingStockQty,
                balanceAfter: level.quantityOnHand,
                unitCostPoisha,
                totalCostPoisha: unitCostPoisha * BigInt(r.openingStockQty),
                referenceType: 'CATALOG_IMPORT',
                referenceId: batch.batchCode,
                note: `Opening stock via CSV import (${r.sku})`,
                createdById: user.id,
              },
            });
            openingStockUnits += r.openingStockQty;
          }
        }
      }

      return { createdProducts, createdVariants, openingStockUnits };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'CATALOG_CSV_IMPORTED',
      entityType: 'Product',
      after: {
        ...result,
        skippedSkusCount: skippedSkus.length,
      },
    });

    void this.webhooks.broadcast(user.organizationId, businessId, 'catalog.updated', {
      action: 'CATALOG_CSV_IMPORTED',
      ...result,
    });

    return {
      ...result,
      skippedSkus,
      skippedRows: skipped,
    };
  }
}
