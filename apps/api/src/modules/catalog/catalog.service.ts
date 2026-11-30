import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProductSourcingMode } from '@biznex/database';
import { bdtToPoisha } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import {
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
  ) {
    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId,
        businessId,
        isActive: true,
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
            isBundle: true,
            trackExpiry: true,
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
      return {
        ...v,
        quantityOnHand: onHand,
        quantityAllocated: allocated,
        quantityAvailable: Math.max(0, onHand - allocated),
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

    const created = await this.prisma.client.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          name: dto.name.trim(),
          slug,
          category: dto.category?.trim() || null,
          description: dto.description?.trim() || null,
          sourcingMode:
            (dto.sourcingMode as ProductSourcingMode) ||
            ProductSourcingMode.PURCHASED,
          isBundle: Boolean(dto.isBundle),
          trackExpiry: Boolean(dto.trackExpiry),
          lowStockAlertAt: dto.lowStockAlertAt ?? 10,
          imageUrl: dto.imageUrl?.trim() || null,
        },
      });

      for (const v of dto.variants) {
        const retailPoisha = bdtToPoisha(v.retailPriceBdt);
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

    return this.prisma.client.productVariant.update({
      where: { id: variantId },
      data: {
        ...(dto.variantName !== undefined ? { variantName: dto.variantName.trim() } : {}),
        ...(dto.barcode !== undefined ? { barcode: dto.barcode.trim() || null } : {}),
        ...(dto.retailPriceBdt !== undefined
          ? { retailPricePoisha: bdtToPoisha(dto.retailPriceBdt) }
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
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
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
        ...(dto.description !== undefined
          ? { description: dto.description.trim() || null }
          : {}),
        ...(dto.sourcingMode !== undefined
          ? { sourcingMode: dto.sourcingMode as ProductSourcingMode }
          : {}),
        ...(dto.trackExpiry !== undefined ? { trackExpiry: dto.trackExpiry } : {}),
        ...(dto.lowStockAlertAt !== undefined
          ? { lowStockAlertAt: dto.lowStockAlertAt }
          : {}),
        ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl.trim() || null } : {}),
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

    return updated;
  }
}
