import {
  Body,
  Controller,
  Delete,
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
import { FraudService } from './fraud.service';
import { CreateFraudBlacklistDto } from './fraud.dto';

@ApiTags('Fraud Blacklist')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class FraudController {
  constructor(private readonly fraudService: FraudService) {}

  @Get('mother/fraud')
  @RequirePermissions('mother:view')
  @ApiOperation({ summary: 'Mother Dashboard Master Fraud Blacklist across all businesses' })
  listMaster(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
  ) {
    return this.fraudService.listMaster(user, search);
  }

  @Get('businesses/:businessId/fraud')
  @RequirePermissions('fraud:read')
  @ApiOperation({ summary: 'List business-specific + global Mother fraud blacklist entries' })
  listForBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.fraudService.listForBusiness(user, businessId);
  }

  @Post('fraud')
  @RequirePermissions('fraud:manage')
  @ApiOperation({ summary: 'Add a phone/IP to a business blacklist or Mother global blacklist' })
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFraudBlacklistDto,
  ) {
    return this.fraudService.addEntry(user, dto);
  }

  @Get('fraud/check/:phone')
  @RequirePermissions('fraud:read')
  @ApiOperation({ summary: 'Check phone against business & organization-wide Master Fraud Blacklist' })
  checkPhone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('phone') phone: string,
    @Query('businessId') businessId?: string,
  ) {
    return this.fraudService.checkPhone(user, phone, businessId);
  }

  @Delete('fraud/:entryId')
  @RequirePermissions('fraud:manage')
  @ApiOperation({ summary: 'Soft-remove a fraud blacklist entry (audited)' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('entryId') entryId: string,
  ) {
    return this.fraudService.deactivate(user, entryId);
  }
}
