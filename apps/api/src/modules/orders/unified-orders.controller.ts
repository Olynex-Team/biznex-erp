import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrdersService } from './orders.service';

@ApiTags('Unified Multi-Business Order Desk')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('unified/orders')
export class UnifiedOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiOperation({
    summary:
      'List orders across all businesses the authenticated user has access to',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('businessId') businessId?: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('fraudStatus') fraudStatus?: string,
    @Query('dateFilter') dateFilter?: string,
    @Query('search') search?: string,
  ) {
    return this.ordersService.listUnifiedOrders(user, {
      page: Number(page || 1),
      limit: Number(limit || 25),
      businessId,
      status,
      source,
      fraudStatus,
      dateFilter,
      search,
    });
  }
}
