import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
}
