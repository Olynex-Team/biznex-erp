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
import { OrdersService } from './orders.service';
import {
  AddOrderNoteDto,
  BulkUpdateOrderStatusDto,
  CreateManualOrderDto,
  CreateOrderExchangeDto,
  CreateOrderRefundDto,
  CreatePosSaleDto,
  OrderPicklistDto,
  UpdateOrderDto,
  UpdateOrderStatusDto,
} from './orders.dto';

@ApiTags('Orders & Offline Quick POS')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Server-paginated omnichannel orders with funnel counts and fraud badges' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('fraudStatus') fraudStatus?: string,
    @Query('dateFilter') dateFilter?: string,
    @Query('search') search?: string,
    @Query('productId') productId?: string,
    @Query('sku') sku?: string,
    @Query('assignedToId') assignedToId?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('courierProvider') courierProvider?: string,
  ) {
    return this.ordersService.listOrders(user.organizationId, businessId, {
      page: Number(page || 1),
      limit: Number(limit || 20),
      status,
      source,
      fraudStatus,
      dateFilter,
      search,
      productId,
      sku,
      assignedToId,
      paymentStatus,
      courierProvider,
    });
  }

  @Get('abandoned')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List incomplete/abandoned website checkouts for call recovery' })
  listAbandoned(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.ordersService.listAbandoned(user.organizationId, businessId);
  }

  @Post('abandoned/:abandonedId/convert')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Convert an abandoned checkout into a real order' })
  convertAbandoned(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('abandonedId') abandonedId: string,
  ) {
    return this.ordersService.convertAbandoned(user, businessId, abandonedId);
  }

  @Post('bulk-status')
  @RequirePermissions('orders:confirm')
  @ApiOperation({ summary: 'Bulk transition order statuses (Bulk Confirm, Bulk Packing, etc.)' })
  bulkStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: BulkUpdateOrderStatusDto,
  ) {
    return this.ordersService.bulkUpdateStatus(user, businessId, dto);
  }

  @Post('picklist')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Generate batch warehouse picklist (with bundle expansion) & 4x6 sticker payload' })
  picklist(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: OrderPicklistDto,
  ) {
    return this.ordersService.generatePicklist(user, businessId, dto.orderIds);
  }

  @Get('customer/:phone')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Customer 360 profile: repeat orders, lifetime spend, delivery rate & BDCourier data' })
  customerProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('phone') phone: string,
  ) {
    return this.ordersService.getCustomerProfile(user, businessId, phone);
  }

  @Get('analytics/ops')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Cancel reason distribution & moderator confirmation/delivery performance' })
  opsAnalytics(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('days') days?: string,
  ) {
    return this.ordersService.getOpsAnalytics(
      user.organizationId,
      businessId,
      Number(days || 30),
    );
  }

  @Get(':orderId')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Get complete order detail (items, notes, shipment, invoice metadata)' })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
  ) {
    return this.ordersService.getOrderById(
      user.organizationId,
      businessId,
      orderId,
    );
  }

  @Patch(':orderId')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Edit order customer details, assigned moderator, fees, or items (pre-dispatch)' })
  updateOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: UpdateOrderDto,
  ) {
    return this.ordersService.updateOrder(user, businessId, orderId, dto);
  }

  @Post()
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Create a manual order (WhatsApp, Messenger, Phone, Facebook, Wholesale)' })
  createManual(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateManualOrderDto,
  ) {
    return this.ordersService.createManualOrder(user, businessId, dto);
  }

  @Post('pos')
  @RequirePermissions('pos:sell')
  @ApiOperation({
    summary:
      'Record instant Offline Showroom / Quick POS sale (deducts FIFO/FEFO stock & posts balanced double-entry ledger)',
  })
  createPosSale(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreatePosSaleDto,
  ) {
    return this.ordersService.createPosSale(user, businessId, dto);
  }

  @Patch(':orderId/status')
  @RequirePermissions('orders:confirm')
  @ApiOperation({
    summary:
      'Transition order status (handles stock reservation, physical dispatch, return inspection queue & auto double-entry)',
  })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateStatus(
      user,
      user.organizationId,
      businessId,
      orderId,
      dto,
    );
  }

  @Post(':orderId/notes')
  @RequirePermissions('orders:write')
  @ApiOperation({ summary: 'Append a moderator call note or follow-up tag to an order' })
  addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: AddOrderNoteDto,
  ) {
    return this.ordersService.addNote(user, businessId, orderId, dto);
  }

  @Post(':orderId/refunds')
  @RequirePermissions('orders:write')
  @ApiOperation({
    summary:
      'Record customer refund (posts Dr 2200 pre-delivery advance refund OR Dr 4100 post-delivery sales refund)',
  })
  recordRefund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: CreateOrderRefundDto,
  ) {
    return this.ordersService.recordOrderRefund(user, businessId, orderId, dto);
  }

  @Post(':orderId/exchange')
  @RequirePermissions('orders:write')
  @ApiOperation({
    summary:
      'Create a linked replacement/exchange order and optionally queue warehouse return inspection on original order',
  })
  createExchange(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: CreateOrderExchangeDto,
  ) {
    return this.ordersService.createExchangeOrder(user, businessId, orderId, dto);
  }
}
