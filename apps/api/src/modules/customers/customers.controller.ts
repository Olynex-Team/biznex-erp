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
import { CustomersService } from './customers.service';
import { UpdateCustomerDto, UpsertCustomerDto } from './customers.dto';

@ApiTags('Customer CRM & Segments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get('businesses/:businessId/customers/cohorts')
  @RequirePermissions('orders:read')
  @ApiOperation({
    summary:
      'P3 Customer Cohort Retention & LTV Analytics (monthly acquisition cohorts, repeat rate, AOV & LTV)',
  })
  getCustomerCohorts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('months') months?: string,
  ) {
    return this.customersService.getCustomerCohorts(
      user.organizationId,
      businessId,
      months ? Number(months) : 6,
    );
  }

  @Get('businesses/:businessId/customers')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Customer CRM directory aggregated by BD phone with risk & LTV' })
  listBusinessCustomers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('search') search?: string,
    @Query('risk') risk?: string,
    @Query('segment') segment?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.customersService.listBusinessCustomers(
      user.organizationId,
      businessId,
      {
        search,
        risk,
        segment,
        page: Number(page || 1),
        limit: Number(limit || 25),
      },
    );
  }

  @Post('businesses/:businessId/customers')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Create or update a persistent business-scoped Customer profile' })
  upsertCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: UpsertCustomerDto,
  ) {
    return this.customersService.upsertCustomer(user, businessId, dto);
  }

  @Patch('businesses/:businessId/customers/:customerId')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Update Customer profile, credit limit, tags, or notes' })
  updateCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('customerId') customerId: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.updateCustomer(user, businessId, customerId, dto);
  }

  @Get('mother/customers')
  @RequirePermissions('mother:view')
  @ApiOperation({ summary: 'Mother consolidated Customer CRM directory across all brands' })
  listMotherCustomers(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('risk') risk?: string,
    @Query('segment') segment?: string,
    @Query('businessId') businessId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.customersService.listMotherCustomers(user, {
      search,
      risk,
      segment,
      businessId,
      page: Number(page || 1),
      limit: Number(limit || 25),
    });
  }
}
