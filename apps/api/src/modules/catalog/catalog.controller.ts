import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CatalogService } from './catalog.service';
import {
  BulkImportCatalogDto,
  BulkUpdateVariantsDto,
  CreateProductDto,
  CreateVariantInputDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './catalog.dto';

@ApiTags('Catalog')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('products')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'List products with variants, virtual bundles, and live stock summary' })
  listProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('search') search?: string,
  ) {
    return this.catalogService.listProducts(
      user.organizationId,
      businessId,
      search,
    );
  }

  @Get('variants/search')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'Fast SKU / barcode / product search for Quick POS and Manual Orders' })
  searchVariants(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('q') q?: string,
    @Query('channel') channel?: string,
  ) {
    return this.catalogService.searchVariants(
      user.organizationId,
      businessId,
      q,
      channel,
    );
  }

  @Post('products')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Create a product with 1+ variants and optional virtual bundle components' })
  createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateProductDto,
  ) {
    return this.catalogService.createProduct(user, businessId, dto);
  }

  @Post('products/:productId/variants')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Add a new SKU variant to an existing product' })
  addVariant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('productId') productId: string,
    @Body() dto: CreateVariantInputDto,
  ) {
    return this.catalogService.addVariant(user, businessId, productId, dto);
  }

  @Patch('products/:productId')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Update product metadata, category, sourcing mode, expiry tracking, or status' })
  updateProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.catalogService.updateProduct(user, businessId, productId, dto);
  }

  @Patch('variants/bulk')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Bulk update pricing, cost, or weight across multiple SKU variants' })
  bulkUpdateVariants(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: BulkUpdateVariantsDto,
  ) {
    return this.catalogService.bulkUpdateVariants(user, businessId, dto);
  }

  @Post('import')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Bulk import products, variants & optional opening stock from CSV' })
  importCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: BulkImportCatalogDto,
  ) {
    return this.catalogService.bulkImportCatalog(user, businessId, dto);
  }

  @Patch('variants/:variantId')
  @RequirePermissions('catalog:write')
  @ApiOperation({ summary: 'Update variant pricing, cost, barcode, or status' })
  updateVariant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.catalogService.updateVariant(user, businessId, variantId, dto);
  }
}
