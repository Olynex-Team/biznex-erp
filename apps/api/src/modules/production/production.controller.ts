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
import { ProductionService } from './production.service';
import {
  CompleteProductionOrderDto,
  ConsumeMtoMaterialDto,
  CreateBomDto,
  CreateMtoJobDto,
  CreateProductionOrderDto,
  StartProductionOrderDto,
  UpdateMtoJobDto,
} from './production.dto';

@ApiTags('Production, BOM & Custom MTO Jobs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/production')
export class ProductionController {
  constructor(private readonly productionService: ProductionService) {}

  @Get('boms')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'List versioned Bills of Materials (BOM) with component stock' })
  listBoms(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.productionService.listBoms(user.organizationId, businessId);
  }

  @Post('boms')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Create a versioned BOM recipe with scrap % and labour/overhead rates' })
  createBom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateBomDto,
  ) {
    return this.productionService.createBom(user, businessId, dto);
  }

  @Patch('boms/:bomId/toggle')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Enable or archive a BOM version' })
  toggleBom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('bomId') bomId: string,
  ) {
    return this.productionService.toggleBomActive(user, businessId, bomId);
  }

  @Get('orders')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'List MTS Production Work Orders and actual batch unit costs' })
  listOrders(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.productionService.listProductionOrders(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('orders')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Create a planned batch MTS Production Work Order' })
  createOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateProductionOrderDto,
  ) {
    return this.productionService.createProductionOrder(user, businessId, dto);
  }

  @Post('orders/:orderId/start')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Start production run: issue raw materials/packaging into WIP (Dr 1210 / Cr 1200, 1230)' })
  startOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: StartProductionOrderDto,
  ) {
    return this.productionService.startProductionOrder(
      user,
      businessId,
      orderId,
      dto,
    );
  }

  @Post('orders/:orderId/complete')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Complete production run: calculate actual unit cost, stamp FEFO batch, post yield journal' })
  completeOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: CompleteProductionOrderDto,
  ) {
    return this.productionService.completeProductionOrder(
      user,
      businessId,
      orderId,
      dto,
    );
  }

  @Post('orders/:orderId/cancel')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Cancel a PLANNED production order' })
  cancelOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
  ) {
    return this.productionService.cancelProductionOrder(
      user,
      businessId,
      orderId,
    );
  }

  // --- MTO Custom Job Tickets ---

  @Get('mto')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'List custom Make-to-Order (MTO) shop-floor job tickets' })
  listMtoJobs(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.productionService.listMtoJobs(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('mto')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Create a custom Make-to-Order job ticket' })
  createMtoJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateMtoJobDto,
  ) {
    return this.productionService.createMtoJob(user, businessId, dto);
  }

  @Patch('mto/:jobId')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Update MTO job stage, artwork URL, custom specs, or labour/overhead costs' })
  updateMtoJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('jobId') jobId: string,
    @Body() dto: UpdateMtoJobDto,
  ) {
    return this.productionService.updateMtoJob(user, businessId, jobId, dto);
  }

  @Post('mto/:jobId/consume')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Issue raw sheets/materials from stock to an MTO job ticket' })
  consumeMtoMaterial(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('jobId') jobId: string,
    @Body() dto: ConsumeMtoMaterialDto,
  ) {
    return this.productionService.consumeMtoMaterial(
      user,
      businessId,
      jobId,
      dto,
    );
  }
}
