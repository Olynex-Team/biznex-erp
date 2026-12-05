import {
  Body,
  Controller,
  Delete,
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
import { BusinessesService } from './businesses.service';
import {
  CreateBusinessDto,
  CreateWebsiteConnectorDto,
  SaveCredentialDto,
  UpdateBusinessDto,
  UpdateFeatureFlagsDto,
  UpdateOperationalSettingsDto,
  UpdateWebsiteConnectorDto,
  UpsertExternalSkuMappingDto,
} from './businesses.dto';

@ApiTags('Businesses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get('templates')
  @ApiOperation({ summary: 'List available fresh-business creation templates' })
  listTemplates() {
    return this.businessesService.listTemplates();
  }

  @Get()
  @ApiOperation({ summary: 'List all accessible business workspaces' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.businessesService.listAccessible(user);
  }

  @Post()
  @RequirePermissions('business:create')
  @ApiOperation({
    summary:
      'Create a brand-new isolated business workspace (auto-seeds default Warehouse & BD Chart of Accounts)',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateBusinessDto,
  ) {
    return this.businessesService.create(user, dto);
  }

  @Get(':businessId')
  @ApiOperation({ summary: 'Get business workspace details, flags, and integration status' })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.businessesService.getById(user, businessId);
  }

  @Patch(':businessId')
  @RequirePermissions('business:manage_settings')
  @ApiOperation({ summary: 'Update business profile (name, invoice prefix, contact, address)' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: UpdateBusinessDto,
  ) {
    return this.businessesService.updateBusiness(user, businessId, dto);
  }

  @Get(':businessId/staff')
  @ApiOperation({ summary: 'List active staff & admins assigned to this business workspace' })
  listStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.businessesService.listBusinessStaff(user, businessId);
  }

  @Patch(':businessId/features')
  @RequirePermissions('business:manage_settings')
  @ApiOperation({ summary: 'Toggle business modules ON/OFF without data loss' })
  updateFeatures(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: UpdateFeatureFlagsDto,
  ) {
    return this.businessesService.updateFeatureFlags(user, businessId, dto);
  }

  @Patch(':businessId/operational-settings')
  @RequirePermissions('business:manage_settings')
  @ApiOperation({
    summary:
      'Update business shipping zones, default courier, fraud guard, WhatsApp & SMS rules',
  })
  updateOperationalSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: UpdateOperationalSettingsDto,
  ) {
    return this.businessesService.updateOperationalSettings(user, businessId, dto);
  }

  @Post(':businessId/credentials')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Save encrypted courier / BDCourier / gateway credentials (AES-256-GCM)' })
  saveCredential(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: SaveCredentialDto,
  ) {
    return this.businessesService.saveCredential(user, businessId, dto);
  }

  @Post(':businessId/connectors')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Generate Website Connector API key + HMAC webhook secret' })
  createConnector(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateWebsiteConnectorDto,
  ) {
    return this.businessesService.createConnector(user, businessId, dto);
  }

  @Get(':businessId/connectors/sku-mappings')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'List external storefront SKU/slug -> Biznex variant mappings' })
  listSkuMappings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.businessesService.listSkuMappings(user, businessId);
  }

  @Post(':businessId/connectors/sku-mappings')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Create or update an external storefront SKU/slug -> Biznex variant mapping' })
  upsertSkuMapping(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: UpsertExternalSkuMappingDto,
  ) {
    return this.businessesService.upsertSkuMapping(user, businessId, dto);
  }

  @Delete(':businessId/connectors/sku-mappings/:mappingId')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Remove an external SKU mapping' })
  deleteSkuMapping(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('mappingId') mappingId: string,
  ) {
    return this.businessesService.deleteSkuMapping(user, businessId, mappingId);
  }

  @Get(':businessId/connectors/deliveries')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'List outbound webhook delivery logs for this business' })
  listConnectorDeliveries(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('connectorId') connectorId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.businessesService.listConnectorDeliveries(
      user,
      businessId,
      connectorId || undefined,
      limit ? Number(limit) : 40,
    );
  }

  @Post(':businessId/connectors/deliveries/:logId/replay')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Replay a previous outbound webhook delivery' })
  replayConnectorDelivery(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('logId') logId: string,
  ) {
    return this.businessesService.replayConnectorDelivery(user, businessId, logId);
  }

  @Get(':businessId/connectors/:connectorId/deliveries')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'List outbound webhook delivery logs for a specific connector' })
  listSingleConnectorDeliveries(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('connectorId') connectorId: string,
    @Query('limit') limit?: string,
  ) {
    return this.businessesService.listConnectorDeliveries(
      user,
      businessId,
      connectorId,
      limit ? Number(limit) : 40,
    );
  }

  @Patch(':businessId/connectors/:connectorId')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Update storefront connector webhook URL or active state' })
  updateConnector(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('connectorId') connectorId: string,
    @Body() dto: UpdateWebsiteConnectorDto,
  ) {
    return this.businessesService.updateConnector(
      user,
      businessId,
      connectorId,
      dto,
    );
  }

  @Post(':businessId/connectors/:connectorId/test')
  @RequirePermissions('business:manage_integrations')
  @ApiOperation({ summary: 'Send a signed test ping webhook to the storefront connector' })
  testConnectorWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('connectorId') connectorId: string,
  ) {
    return this.businessesService.testConnectorWebhook(
      user,
      businessId,
      connectorId,
    );
  }
}
