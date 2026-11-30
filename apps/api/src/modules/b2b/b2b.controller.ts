import {
  Body,
  Controller,
  Get,
  Param,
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
import { B2bService } from './b2b.service';
import {
  CreateDealerChallanDto,
  CreateDealerDto,
  RecordDealerPaymentDto,
} from './b2b.dto';

@ApiTags('Wholesale & B2B Dealers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/b2b')
export class B2bController {
  constructor(private readonly b2bService: B2bService) {}

  @Get('dealers')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List B2B wholesale dealers with live credit limits and receivables' })
  listDealers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.b2bService.listDealers(user.organizationId, businessId);
  }

  @Post('dealers')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Register a B2B dealer with credit cap and wholesale discount tier' })
  createDealer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateDealerDto,
  ) {
    return this.b2bService.createDealer(user, businessId, dto);
  }

  @Get('dealers/:dealerId/ledger')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Chronological B2B dealer statement of account (Challans + Payments)' })
  dealerLedger(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('dealerId') dealerId: string,
  ) {
    return this.b2bService.getDealerLedger(
      user.organizationId,
      businessId,
      dealerId,
    );
  }

  @Post('dealers/:dealerId/payments')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Record B2B dealer collection receipt (Dr Cash/Bank/MFS / Cr 1110 B2B Receivable)' })
  recordPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('dealerId') dealerId: string,
    @Body() dto: RecordDealerPaymentDto,
  ) {
    return this.b2bService.recordDealerPayment(user, businessId, dealerId, dto);
  }

  @Get('challans')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List B2B wholesale delivery challans & credit invoices' })
  listChallans(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.b2bService.listChallans(user.organizationId, businessId);
  }

  @Post('challans')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Issue B2B Delivery Challan: deducts FEFO/FIFO stock & posts double-entry revenue/COGS' })
  createChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateDealerChallanDto,
  ) {
    return this.b2bService.createChallan(user, businessId, dto);
  }
}
