import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MarketingService } from './marketing.service';
import { CreateAdSpendDto } from './marketing.dto';

@ApiTags('Marketing & Ad Spend ROI')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/marketing')
export class MarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  @Get('ad-spend')
  @RequirePermissions('marketing:read')
  @ApiOperation({ summary: 'List manual daily/monthly ad spend entries (BDT & USD x rate)' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.marketingService.listAdSpend(user.organizationId, businessId);
  }

  @Post('ad-spend')
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Record manual ad spend (BDT or USD x bank dollar rate; auto-posts double-entry ledger)' })
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateAdSpendDto,
  ) {
    return this.marketingService.recordAdSpend(user, businessId, dto);
  }

  @Delete('ad-spend/:entryId')
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Delete ad spend entry and post balanced journal reversal' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('entryId') entryId: string,
  ) {
    return this.marketingService.deleteAdSpend(user, businessId, entryId);
  }

  @Get('analytics')
  @RequirePermissions('marketing:read')
  @ApiOperation({ summary: 'True Delivered ROAS, CPA per Raw/Confirmed/Delivered order, and Product Profitability' })
  analytics(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.marketingService.getMarketingAnalytics(
      user.organizationId,
      businessId,
    );
  }

  @Get('profitability')
  @RequirePermissions('marketing:read')
  @ApiOperation({ summary: 'Real-Time Product Profit Engine: Live Actual breakdown + 30-day What-If Simulator defaults' })
  liveProfitability(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('days') days?: string,
  ) {
    return this.marketingService.getLiveProductProfitability(
      user.organizationId,
      businessId,
      days !== undefined ? Number(days) : 30,
    );
  }

  @Get('attribution')
  @RequirePermissions('marketing:read')
  @ApiOperation({
    summary:
      'P3 Ad-ROAS & UTM Campaign Attribution (Blended MER, Platform Breakdown & Campaign ROAS / CPA)',
  })
  attribution(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('days') days?: string,
  ) {
    return this.marketingService.getCampaignAttribution(
      user.organizationId,
      businessId,
      days !== undefined ? Number(days) : 90,
    );
  }
}
