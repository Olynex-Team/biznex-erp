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
  CreateCustomerMaterialLotDto,
  CreateFabricationJobDto,
  CreateMtoJobDto,
  CreateProductionOrderDto,
  CreateSheetRemnantDto,
  LogScrapDto,
  MaterialTrueUpDto,
  MoveCustomerMaterialDto,
  QuickDailyOutputDto,
  RecordMtoJobPaymentDto,
  SellScrapDto,
  StartProductionOrderDto,
  UpdateMtoJobDto,
  UpdateSheetRemnantStatusDto,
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

  // --- 1-Click Factory Output, Month-End True-Up, Cutnex Fabrication & Scrap Recovery ---

  @Post('quick-output')
  @RequirePermissions('production:manage')
  @ApiOperation({
    summary: '1-click daily factory output: backflushes active BOM materials & adds finished stock',
  })
  quickDailyOutput(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: QuickDailyOutputDto,
  ) {
    return this.productionService.quickDailyOutput(user, businessId, dto);
  }

  @Post('material-true-up')
  @RequirePermissions('production:manage')
  @ApiOperation({
    summary: 'Month-end physical raw material count reconciliation (adjusts variance vs. BOM backflush)',
  })
  materialTrueUp(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: MaterialTrueUpDto,
  ) {
    return this.productionService.materialTrueUp(user, businessId, dto);
  }

  @Post('fabrication-job')
  @RequirePermissions('production:manage')
  @ApiOperation({
    summary: 'Create Cutnex / workshop job (Our Sheet sq.ft. deducted OR Customer-supplied sheet)',
  })
  createFabricationJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateFabricationJobDto,
  ) {
    return this.productionService.createFabricationJob(user, businessId, dto);
  }

  @Get('scrap/summary')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'Get sellable scrap balance (kg), wastage cost & scrap revenue history' })
  scrapSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.productionService.getScrapSummary(user.organizationId, businessId);
  }

  @Get('cost-analytics')
  @RequirePermissions('production:read')
  @ApiOperation({
    summary:
      'P2 Management Analytics: Variable vs Full Loaded Manufacturing Unit Cost (Khamari) & Laser Machine-Hour Profitability (Cutnex)',
  })
  costAnalytics(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.productionService.getCostAnalytics(
      user.organizationId,
      businessId,
      { period, from, to },
    );
  }

  @Post('scrap/log')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Log daily offcut/wastage in kg (optionally deduct unusable sq.ft. from sheet stock)' })
  logScrap(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: LogScrapDto,
  ) {
    return this.productionService.logScrapWastage(user, businessId, dto);
  }

  @Post('scrap/sell')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Sell accumulated metal/factory scrap and post revenue (4040)' })
  sellScrap(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: SellScrapDto,
  ) {
    return this.productionService.sellScrap(user, businessId, dto);
  }

  // --- Cutnex Sheet Remnants, Customer Material Custody & Job Payments/Invoices ---

  @Get('remnants')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'List reusable rectangular sheet remnants on the Cutnex offcut rack' })
  listRemnants(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.productionService.listSheetRemnants(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('remnants')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Register a usable rectangular metal sheet remnant' })
  createRemnant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateSheetRemnantDto,
  ) {
    return this.productionService.createSheetRemnant(user, businessId, dto);
  }

  @Patch('remnants/:remnantId/status')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Mark a sheet remnant as CONSUMED (by job), SCRAPPED, or AVAILABLE' })
  updateRemnantStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('remnantId') remnantId: string,
    @Body() dto: UpdateSheetRemnantStatusDto,
  ) {
    return this.productionService.updateSheetRemnantStatus(
      user,
      businessId,
      remnantId,
      dto,
    );
  }

  @Get('customer-materials')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'List off-balance-sheet customer-supplied material custody lots' })
  listCustomerMaterials(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.productionService.listCustomerMaterialLots(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('customer-materials')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Receive customer-supplied sheet lot into off-balance-sheet custody' })
  createCustomerMaterialLot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateCustomerMaterialLotDto,
  ) {
    return this.productionService.createCustomerMaterialLot(user, businessId, dto);
  }

  @Post('customer-materials/:lotId/move')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Record cut, return, or scrap movement against a customer material custody lot' })
  moveCustomerMaterial(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('lotId') lotId: string,
    @Body() dto: MoveCustomerMaterialDto,
  ) {
    return this.productionService.moveCustomerMaterial(user, businessId, lotId, dto);
  }

  @Post('mto/:jobId/payments')
  @RequirePermissions('production:manage')
  @ApiOperation({ summary: 'Collect due payment or advance deposit on a Cutnex MTO / fabrication job' })
  recordMtoJobPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('jobId') jobId: string,
    @Body() dto: RecordMtoJobPaymentDto,
  ) {
    return this.productionService.recordMtoJobPayment(user, businessId, jobId, dto);
  }

  @Get('mto/:jobId/invoice')
  @RequirePermissions('production:read')
  @ApiOperation({ summary: 'Get printable Job Invoice payload (material vs cutting breakdown & payment ledger)' })
  getMtoJobInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.productionService.getMtoJobInvoice(
      user.organizationId,
      businessId,
      jobId,
    );
  }
}
