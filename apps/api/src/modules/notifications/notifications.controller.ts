import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SendManualSmsDto } from './notifications.dto';
import { SmsService } from './sms.service';

@ApiTags('SMS Automation & Logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/notifications')
export class NotificationsController {
  constructor(private readonly smsService: SmsService) {}

  @Get('sms-logs')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List BulkSMSBD delivery & automation logs' })
  listLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('limit') limit?: string,
  ) {
    return this.smsService.listLogs(
      user.organizationId,
      businessId,
      Number(limit || 100),
    );
  }

  @Post('sms/send')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Send a manual or test SMS via business SMS_GATEWAY credentials' })
  sendManual(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: SendManualSmsDto,
  ) {
    return this.smsService.sendSms({
      organizationId: user.organizationId,
      businessId,
      phone: dto.phone,
      message: dto.message,
      eventType: dto.eventType || 'MANUAL',
      orderId: dto.orderId,
    });
  }
}
