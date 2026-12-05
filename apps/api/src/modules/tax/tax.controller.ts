import {
  Body,
  Controller,
  Get,
  Param,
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
import { TaxService } from './tax.service';
import {
  CreateManualMushakDto,
  IssueMushakFromOrderDto,
  RecordVatTreasuryPaymentDto,
  VoidMushakDto,
} from './tax.dto';

@ApiTags('Bangladesh VAT & NBR Mushak-6.3 Tax Engine')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/tax')
export class TaxController {
  constructor(private readonly taxService: TaxService) {}

  @Get('summary')
  @RequirePermissions('accounting:read')
  @ApiOperation({
    summary:
      'Monthly NBR VAT Return (Mushak-9.1) summary: Output VAT, Treasury Remittances & GL 2300 balance',
  })
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('periodMonth') periodMonth?: string,
  ) {
    return this.taxService.getTaxSummary(
      user.organizationId,
      businessId,
      periodMonth,
    );
  }

  @Get('mushak-6-3')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List issued NBR Mushak-6.3 tax invoices' })
  listChallans(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('periodMonth') periodMonth?: string,
  ) {
    return this.taxService.listChallans(
      user.organizationId,
      businessId,
      periodMonth,
    );
  }

  @Get('mushak-6-3/:challanId')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'Fetch structured NBR Mushak-6.3 Tax Invoice detail for printing' })
  getChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('challanId') challanId: string,
  ) {
    return this.taxService.getChallanDetail(
      user.organizationId,
      businessId,
      challanId,
    );
  }

  @Post('mushak-6-3/from-order/:orderId')
  @RequirePermissions('accounting:post')
  @ApiOperation({
    summary: 'Issue sequential NBR Mushak-6.3 Tax Invoice from an existing Order',
  })
  issueFromOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: IssueMushakFromOrderDto,
  ) {
    return this.taxService.issueMushakFromOrder(user, businessId, orderId, dto);
  }

  @Post('mushak-6-3/manual')
  @RequirePermissions('accounting:post')
  @ApiOperation({
    summary: 'Issue standalone NBR Mushak-6.3 Tax Invoice for B2B / Cutnex corporate clients',
  })
  issueManual(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateManualMushakDto,
  ) {
    return this.taxService.issueManualMushak(user, businessId, dto);
  }

  @Post('mushak-6-3/:challanId/void')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Void a Mushak-6.3 Tax Invoice and post balanced GL reversal' })
  voidChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('challanId') challanId: string,
    @Body() dto: VoidMushakDto,
  ) {
    return this.taxService.voidChallan(user, businessId, challanId, dto.reason);
  }

  @Post('treasury-payment')
  @RequirePermissions('accounting:post')
  @ApiOperation({
    summary: 'Record NBR e-Challan Treasury VAT deposit (Dr 2300 VAT Payable / Cr Bank)',
  })
  recordTreasuryPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: RecordVatTreasuryPaymentDto,
  ) {
    return this.taxService.recordTreasuryPayment(user, businessId, dto);
  }
}
